// 내 음악 파일 보관함: 사용자가 고른 음악 파일과 분석 결과를 이 브라우저(IndexedDB)에 저장한다
//
// [한눈에 보기]
//   파일 고르기 · 끌어다 놓기 ─▶ 디코딩 ─▶ analyzeAudio (박자 · 대역별 onset) ─▶ saveFile()
//                                                                              ├ meta  : 제목 · BPM · 길이 (목록용, 가벼움)
//                                                                              └ data  : 원본 파일 + 분석 배열 (고를 때만 읽음)
//   다음 방문: listFiles()로 목록 → 곡을 고르면 loadData() → 다시 분석하지 않고 바로 시작
//
// [설명] 파일은 서버로 올리지 않는다. 이 브라우저 안에만 있고, 사이트 데이터를 지우면 같이 지워진다.
//   IndexedDB를 못 쓰면(시크릿 모드 일부 등) 이번 방문 동안만 메모리에 둔다.

import type { Analysis } from './music';

/** 목록에 보이는 곡 정보 */
export interface FileTrack {
  id: string; // 'file:이름:크기'
  title: string;
  size: number;
  durationMs: number;
  bpm: number;
  addedAt: number;
  /** 💿 로컬 앨범 곡이면 (localdir.ts) — 파일은 폴더에서 읽고, 여기엔 저장하지 않음 */
  local?: import('./localdir').LocalSong;
  artist?: string;
  album?: string;
  /** 표지 그림용 세기 모양 (분석 전이면 없음) */
  shape?: number[];
}

interface FileData {
  id: string;
  blob: Blob;
  analysis: Analysis;
}

const DB_NAME = 'airband-music';
const DB_VERSION = 1;
const META = 'meta';
const DATA = 'data';

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memMeta = new Map<string, FileTrack>();
const memData = new Map<string, FileData>();

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('저장 취소됨'));
  });
}

/** 같은 파일(이름 · 크기)은 같은 id → 다시 추가해도 하나만 */
export const fileIdOf = (f: File) => `file:${f.name}:${f.size}`;

/** 파일 이름 → 곡 제목 (확장자 · 밑줄 정리) */
export function titleOfFile(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim() || name;
}

/** 저장된 곡 목록 (최근에 추가한 것이 앞) */
export async function listFiles(): Promise<FileTrack[]> {
  const db = await openDb();
  let list: FileTrack[] = [...memMeta.values()];
  if (db) {
    try {
      list = await done(db.transaction(META).objectStore(META).getAll() as IDBRequest<FileTrack[]>);
    } catch {
      // 읽기 실패 — 메모리 목록
    }
  }
  return list.sort((a, b) => b.addedAt - a.addedAt);
}

/** 곡 저장 (분석 결과 포함). 저장 공간이 모자라면 메모리에만 두고 false */
export async function saveFile(meta: FileTrack, blob: Blob, analysis: Analysis): Promise<boolean> {
  memMeta.set(meta.id, meta);
  memData.set(meta.id, { id: meta.id, blob, analysis });
  const db = await openDb();
  if (!db) return false;
  try {
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).put(meta);
    tx.objectStore(DATA).put({ id: meta.id, blob, analysis });
    await txDone(tx);
    // 저장됐으면 메모리 사본은 버린다 (큰 파일 여러 개를 메모리에 들고 있지 않게)
    memData.delete(meta.id);
    memMeta.delete(meta.id);
    return true;
  } catch (err) {
    console.warn('음악 파일 저장 실패 (이번 방문 동안만 유지)', err);
    return false;
  }
}

/** 분석만 다시 저장 (BPM ×2 · ÷2 고친 뒤) */
export async function updateAnalysis(meta: FileTrack, analysis: Analysis): Promise<void> {
  const mem = memData.get(meta.id);
  if (mem) {
    mem.analysis = analysis;
    memMeta.set(meta.id, meta);
  }
  const db = await openDb();
  if (!db) return;
  try {
    const old = await done(db.transaction(DATA).objectStore(DATA).get(meta.id) as IDBRequest<FileData | undefined>);
    if (!old) return;
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).put(meta);
    tx.objectStore(DATA).put({ ...old, analysis });
    await txDone(tx);
  } catch (err) {
    console.warn('분석 저장 실패', err);
  }
}

/** 곡 하나의 원본 파일 + 분석 결과 */
export async function loadData(id: string): Promise<FileData | null> {
  const mem = memData.get(id);
  if (mem) return mem;
  const db = await openDb();
  if (!db) return null;
  try {
    return (await done(db.transaction(DATA).objectStore(DATA).get(id) as IDBRequest<FileData | undefined>)) ?? null;
  } catch {
    return null;
  }
}

export async function deleteFile(id: string): Promise<void> {
  memMeta.delete(id);
  memData.delete(id);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction([META, DATA], 'readwrite');
    tx.objectStore(META).delete(id);
    tx.objectStore(DATA).delete(id);
    await txDone(tx);
  } catch (err) {
    console.warn('삭제 실패', err);
  }
}
