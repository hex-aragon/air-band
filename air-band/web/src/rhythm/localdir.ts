// 💿 로컬 앨범: 내 컴퓨터의 음악 폴더를 통째로 연결해서 리듬 게임 곡 목록으로 쓴다
//
// [한눈에 보기]
//   📂 폴더 연결 (showDirectoryPicker) ─▶ 폴더 손잡이(handle)를 IndexedDB에 기억 ─▶ 다음 방문엔 "다시 열기" 한 번
//        └ 하위 폴더 = 앨범 (kpop_otto · rock_mix …)
//   곡마다: 처음 한 번 디코딩 → analyzeAudio → 분석 결과만 저장 (파일 자체는 저장하지 않음 — 원본은 폴더에 그대로)
//
// [설명] 브라우저는 보안 때문에 "C:\…\downloads" 같은 경로를 스스로 열 수 없다. 사용자가 폴더 고르기 창에서 한 번 골라 줘야 한다.
//   크롬 · 엣지는 그 폴더 손잡이를 기억할 수 있어서 다음부터는 "다시 열기" 버튼 한 번(권한 확인)이면 된다.
//   그 기능이 없는 브라우저(파이어폭스 · 사파리)는 폴더를 고를 때마다 이번 방문 동안만 쓴다 (분석 결과는 그래도 기억).
//   파일은 서버로 올리지 않는다.

import type { Analysis } from './music';

/** 폴더 안 곡 하나 */
export interface LocalSong {
  id: string; // 'local:이름:크기' — 같은 파일이면 폴더를 다시 골라도 같은 id (분석 결과 재사용)
  title: string;
  artist: string;
  album: string; // 하위 폴더 이름 (맨 위에 있으면 연결한 폴더 이름)
  size: number;
  file: () => Promise<File>;
}

/** 곡마다 저장하는 분석 결과 (+ 표지 그림용 세기 모양) */
export interface LocalAnalysis {
  id: string;
  analysis: Analysis;
  bpm: number;
  durationMs: number;
  /** 곡을 48칸으로 나눈 세기 0~1 — 표지 그림 */
  shape: number[];
}

/** 이보다 큰 파일은 한 시간짜리 메들리 같은 것 — 디코딩하면 메모리가 1GB를 넘어서 건너뛴다 */
export const MAX_LOCAL_BYTES = 40 * 1024 * 1024;
const AUDIO_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;

// ---------------------------------------------------------------------------
// File System Access API (크롬 · 엣지) — 타입이 기본 lib에 없어서 필요한 만큼만
// ---------------------------------------------------------------------------
interface FsHandle {
  kind: 'file' | 'directory';
  name: string;
}
interface FsFile extends FsHandle {
  kind: 'file';
  getFile(): Promise<File>;
}
interface FsDir extends FsHandle {
  kind: 'directory';
  values(): AsyncIterable<FsFile | FsDir>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}
export type DirHandle = FsDir;

export const canPickDir = () => typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

/** 폴더 고르기 창 (사용자 클릭 안에서 불러야 함). 취소하면 null */
export async function pickDir(): Promise<DirHandle | null> {
  try {
    const picker = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker;
    const dir = await picker({ id: 'airband-music', mode: 'read' });
    await rememberDir(dir);
    return dir;
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return null;
    throw err;
  }
}

/** 기억한 폴더의 읽기 권한: granted = 바로 읽음, prompt = "다시 열기"를 눌러야 함 */
export async function dirPermission(dir: DirHandle, ask: boolean): Promise<PermissionState> {
  try {
    const q = await dir.queryPermission?.({ mode: 'read' });
    if (q === 'granted' || !ask) return q ?? 'granted';
    return (await dir.requestPermission?.({ mode: 'read' })) ?? 'denied';
  } catch {
    return 'denied';
  }
}

/** 폴더 안 음악 파일 전부 (하위 폴더 3단계까지) */
export async function scanDir(dir: DirHandle): Promise<LocalSong[]> {
  const out: LocalSong[] = [];
  const walk = async (d: DirHandle, album: string, depth: number) => {
    for await (const h of d.values()) {
      if (h.name.startsWith('.')) continue;
      if (h.kind === 'directory') {
        if (depth < 3) await walk(h, depth === 0 ? h.name : album, depth + 1);
      } else if (AUDIO_RE.test(h.name)) {
        const f = await h.getFile();
        out.push(songOf(f.name, f.size, album, () => h.getFile()));
      }
    }
  };
  await walk(dir, dir.name, 0);
  return sortSongs(out);
}

/** 폴더 고르기를 못 쓰는 브라우저: <input webkitdirectory>로 받은 파일 목록 (이번 방문 동안만) */
export function scanFileList(files: FileList | File[]): LocalSong[] {
  const out: LocalSong[] = [];
  for (const f of files) {
    if (!AUDIO_RE.test(f.name)) continue;
    const parts = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split('/').filter((p) => !p.startsWith('.'));
    // parts[0] = 고른 폴더, parts[1] = 하위 폴더(앨범)
    const album = parts.length > 2 ? parts[1] : parts.length > 1 ? parts[0] : '내 파일';
    out.push(songOf(f.name, f.size, album, async () => f));
  }
  return sortSongs(out);
}

function sortSongs(list: LocalSong[]): LocalSong[] {
  const seen = new Set<string>();
  return list
    .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .sort((a, b) => a.album.localeCompare(b.album, 'ko') || a.title.localeCompare(b.title, 'ko', { numeric: true }));
}

function songOf(name: string, size: number, album: string, file: () => Promise<File>): LocalSong {
  const { title, artist } = parseName(name);
  return { id: `local:${name}:${size}`, title, artist, album, size, file };
}

/**
 * 파일 이름 → 제목 · 가수.
 *   "01 - Metallica： The Memory Remains (Official Music Video).mp3" → Metallica / The Memory Remains
 *   "TWS - 내 이름을 불러줘 (Call My Name).mp3" → TWS / 내 이름을 불러줘 (Call My Name)   (공식 영상 표시만 지움)
 */
export function parseName(file: string): { title: string; artist: string } {
  let s = file.replace(/\.[a-z0-9]{2,5}$/i, '');
  s = s.replace(/^\s*\d{1,3}\s*(?:[-–.]\s*)?(?=\S)/, ''); // 앞 번호 "01 - "
  s = s.replace(/[_]+/g, ' ');
  // 유튜브 꼬리표: (Official Music Video) [4K UPGRADE] 'Official Audio' (Remastered) …
  const tag = /\s*[([]\s*(?:official|4k|hd|remaster|lyric|m\/?v|audio|video|visualizer)[^)\]]*[)\]]/gi;
  s = s.replace(tag, '').replace(/\s*\b(?:official\s+(?:audio|music\s+video|video|mv)|M\/V)\b\s*$/i, '');
  s = s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/⧸/g, '/').replace(/：/g, ':').trim();
  let artist = '';
  let title = s;
  // "가수 - 제목" · "제목 – 가수"(Linkin Park 식) · "가수: 제목"
  const dash = s.match(/^(.+?)\s+[-–]\s+(.+)$/);
  if (dash) {
    [artist, title] = [dash[1], dash[2]];
    if (/\]$|\)$/.test(artist) || /^\s*Linkin Park\s*$/i.test(title)) [artist, title] = [title, artist];
  } else {
    const colon = s.match(/^([^:]{2,30}):\s+(.+)$/);
    if (colon) [artist, title] = [colon[1], colon[2]];
  }
  // 가수 'Title' 식 (CORTIS 코르티스 'REDRED')
  const quoted = title.match(/^(.*?)\s*'([^']+)'\s*(.*)$/);
  if (!artist && quoted && quoted[1]) {
    artist = quoted[1];
    title = (quoted[2] + ' ' + quoted[3]).trim();
  } else if (quoted && !quoted[1]) title = (quoted[2] + ' ' + quoted[3]).trim();
  title = title.replace(/\s*\bft\.?\s.*$/i, '').trim() || s;
  return { title, artist: artist.trim() };
}

// ---------------------------------------------------------------------------
// 저장 (IndexedDB 'airband-local'): 폴더 손잡이 · 곡별 분석 결과
// ---------------------------------------------------------------------------
const DB = 'airband-local';
const DIRS = 'dirs';
const ANA = 'analysis';
let dbp: Promise<IDBDatabase | null> | null = null;
const memAna = new Map<string, LocalAnalysis>();

function db(): Promise<IDBDatabase | null> {
  dbp ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(DIRS)) d.createObjectStore(DIRS);
        if (!d.objectStoreNames.contains(ANA)) d.createObjectStore(ANA, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function rememberDir(dir: DirHandle): Promise<void> {
  const d = await db();
  if (!d) return;
  try {
    await req(d.transaction(DIRS, 'readwrite').objectStore(DIRS).put(dir, 'main'));
  } catch (err) {
    console.warn('폴더 기억 실패', err);
  }
}

export async function savedDir(): Promise<DirHandle | null> {
  const d = await db();
  if (!d) return null;
  try {
    return ((await req(d.transaction(DIRS).objectStore(DIRS).get('main'))) as DirHandle | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function forgetDir(): Promise<void> {
  const d = await db();
  if (!d) return;
  try {
    await req(d.transaction(DIRS, 'readwrite').objectStore(DIRS).delete('main'));
  } catch {
    // 무시
  }
}

/** 저장된 분석 결과 전부 (목록 표시용 — 곡 수가 많아도 수십 MB 이하) */
export async function loadAllAnalysis(): Promise<Map<string, LocalAnalysis>> {
  const m = new Map(memAna);
  const d = await db();
  if (!d) return m;
  try {
    for (const a of (await req(d.transaction(ANA).objectStore(ANA).getAll())) as LocalAnalysis[]) m.set(a.id, a);
  } catch {
    // 읽기 실패
  }
  return m;
}

export async function saveAnalysis(a: LocalAnalysis): Promise<void> {
  memAna.set(a.id, a);
  const d = await db();
  if (!d) return;
  try {
    await req(d.transaction(ANA, 'readwrite').objectStore(ANA).put(a));
    memAna.delete(a.id);
  } catch (err) {
    console.warn('분석 저장 실패 (이번 방문 동안만)', err);
  }
}

/** 표지 그림용: 곡 전체 세기를 48칸으로 (0~1) */
export function shapeOf(a: Analysis, n = 48): number[] {
  const p = a.power;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f0 = Math.floor((i / n) * p.length);
    const f1 = Math.max(f0 + 1, Math.floor(((i + 1) / n) * p.length));
    let s = 0;
    for (let f = f0; f < f1; f++) s += p[f];
    out.push(Math.sqrt(s / (f1 - f0)));
  }
  const max = Math.max(...out, 1e-9);
  return out.map((v) => Math.round((v / max) * 100) / 100);
}

/** 문자열 → 색상(0~360). 곡마다 표지 색이 다르게, 같은 곡은 늘 같게 */
export function hueOfText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 360;
}

const coverCache = new Map<string, string>();
/**
 * 표지 그림 (앨범 아트 대신): 곡의 세기 모양을 원형 막대로 — 조용한 인트로는 짧게, 후렴은 길게.
 * MP3에 표지가 없어도(유튜브에서 받은 파일) 곡마다 다른 그림이 나온다. 결과는 data URL (메모리에만 보관)
 */
export function coverArt(key: string, shape: number[] | null, size = 240): string {
  const ck = `${key}:${shape ? 1 : 0}`;
  const hit = coverCache.get(ck);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const hue = hueOfText(key);
  const bg = g.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, `hsl(${hue} 70% 22%)`);
  bg.addColorStop(1, `hsl(${(hue + 50) % 360} 75% 10%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  // 레코드판 홈
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  for (let r = size * 0.12; r < size * 0.48; r += 5) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  // 조용한 곳 ~ 가장 센 곳을 0~1로 펴서 (대부분 시끄러운 록도 모양이 보이게)
  const lo = shape ? Math.min(...shape) : 0;
  const sh = shape
    ? shape.map((v) => ((v - lo) / Math.max(1e-6, 1 - lo)) ** 1.6)
    : Array.from({ length: 48 }, (_, i) => 0.25 + 0.15 * Math.sin(i * 0.7 + hue));
  const n = sh.length;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const v = sh[i];
    const r0 = size * 0.17;
    const r1 = r0 + size * (0.06 + 0.26 * v);
    g.strokeStyle = `hsla(${(hue + v * 70) % 360}, 95%, ${55 + v * 20}%, ${shape ? 0.95 : 0.35})`;
    g.lineWidth = Math.max(2, ((Math.PI * 2 * r0) / n) * 0.62);
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.stroke();
  }
  g.fillStyle = `hsl(${hue} 85% 62%)`;
  g.beginPath();
  g.arc(cx, cy, size * 0.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.75)';
  g.beginPath();
  g.arc(cx, cy, size * 0.022, 0, Math.PI * 2);
  g.fill();
  const url = c.toDataURL('image/jpeg', 0.82);
  coverCache.set(ck, url);
  return url;
}
