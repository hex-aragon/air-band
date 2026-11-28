// 개발자 모드: 연주 데이터 기록 · 일치도 점검 (2026-11-29)
//
// [한눈에 보기]
//   개발자 모드를 켜면(위 메뉴 "🔧 개발자 모드", 또는 주소 끝 ?debug) 리듬 게임 한 곡 동안
//     - 스틱 방향(모션 25Hz, 손별), 타격(보드 시각 · 받은 시각 · 드럼 · 세기 · 손), 노트 판정
//   을 전부 기록한다. 곡이 끝나면 결과 화면 아래에 "🔧 연주 분석"이 나온다:
//     드럼별 일치율 · 헷갈린 표(노린 드럼 → 보드가 읽은 드럼) · 타이밍 · 타격 순간 스틱 각도 · BLE 지연 · 고칠 점.
//   기록은 JSON · CSV로 내려받을 수 있고, 최근 5곡은 브라우저에 남는다(airband.debug.sessions).
//   개발자 모드가 꺼져 있으면 아무것도 기록하지 않는다(일반 모드).
import type { MotionEvent } from './ble';

const DEV_KEY = 'airband.dev';
const SESSIONS_KEY = 'airband.debug.sessions';
const KEEP_SESSIONS = 5;

export const DRUM_NAME = ['스네어', '킥', '하이햇', '탐', '크래시'];
const HAND_NAME = ['오른손', '왼손'];

export function isDevMode(): boolean {
  try {
    if (new URLSearchParams(location.search).has('debug')) return true;
    return localStorage.getItem(DEV_KEY) === '1';
  } catch {
    return false;
  }
}
export function setDevMode(on: boolean): void {
  try {
    localStorage.setItem(DEV_KEY, on ? '1' : '0');
  } catch {
    // 저장 불가
  }
}

/** 기록 한 줄들 (시각 t = 곡 시작 기준 ms) */
export interface MotionRec {
  t: number;
  hand: number;
  h: number;
  e: number;
  zone: number;
  g: number;
}
export interface HitRec {
  t: number;
  hand: number;
  cls: number;
  vel: number;
  /** 센서 타격이면 보드 시각 → 페이지 시각으로 옮긴 값과 실제로 받은 시각 (BLE 지연 = recv - board) */
  board?: number;
  recv?: number;
  sensor: boolean;
  /** 그 순간 쳐야 했던 노트의 드럼 (없으면 헛스윙) */
  want?: number;
  /** 맞힌 노트와의 시각 차 (ms, + = 늦음) */
  delta?: number;
  judgement?: string;
  /** 타격 순간 스틱 각도 (가장 최근 모션) */
  h?: number;
  e?: number;
  motionAge?: number;
}
export interface MissRec {
  t: number;
  lane: number;
}
export interface Session {
  version: 1;
  startedAt: string;
  title: string;
  meta: Record<string, unknown>;
  notes: number;
  motion: MotionRec[];
  hits: HitRec[];
  misses: MissRec[];
}

export class PlayLog {
  private s: Session | null = null;
  /** 곡 시작 시각(performance.now 기준)을 돌려주는 함수 — 곡마다 시작 시각을 늦게 정하므로 그때그때 읽는다 */
  private startFn: () => number = () => 0;
  private get start(): number {
    return this.startFn();
  }
  private last: (MotionRec | null)[] = [null, null];

  get active(): boolean {
    return this.s !== null;
  }

  begin(title: string, notes: number, startFn: () => number, meta: Record<string, unknown>): void {
    this.startFn = startFn;
    this.last = [null, null];
    this.s = { version: 1, startedAt: new Date().toISOString(), title, meta, notes, motion: [], hits: [], misses: [] };
  }

  motion(m: MotionEvent): void {
    const hand = m.hand ?? 0;
    const r: MotionRec = { t: round(m.receivedAt - this.start), hand, h: round(m.headingDeg, 1), e: round(m.elevationDeg, 1), zone: m.zone, g: round(m.accelG, 2) };
    if (hand < 2) this.last[hand] = r;
    this.s?.motion.push(r);
  }

  hit(r: Omit<HitRec, 'h' | 'e' | 'motionAge'>): void {
    if (!this.s) return;
    const m = this.last[r.hand] ?? null;
    const rec: HitRec = { ...r, t: round(r.t), board: r.board === undefined ? undefined : round(r.board - this.start), recv: r.recv === undefined ? undefined : round(r.recv - this.start) };
    if (m && r.sensor) {
      rec.h = m.h;
      rec.e = m.e;
      rec.motionAge = round((r.recv ?? r.t + this.start) - this.start - m.t);
    }
    this.s.hits.push(rec);
  }

  miss(t: number, lane: number): void {
    this.s?.misses.push({ t: round(t), lane });
  }

  /** 곡 끝: 기록을 닫고 브라우저에 최근 5곡으로 남긴다 */
  finish(): Session | null {
    const s = this.s;
    this.s = null;
    if (!s) return null;
    try {
      const prev = JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]') as Session[];
      const all = [...prev, s].slice(-KEEP_SESSIONS);
      // 너무 크면(모션이 많음) 오래된 것부터 버림
      while (all.length > 1 && JSON.stringify(all).length > 3_000_000) all.shift();
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(all));
    } catch {
      // 저장 공간 부족 — 내려받기는 여전히 됨
    }
    return s;
  }
}

export function savedSessions(): Session[] {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]') as Session[];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 분석
// ---------------------------------------------------------------------------
export interface Analysis {
  notes: number;
  sensorHits: number;
  /** 노린 드럼(행) → 읽힌 드럼(열) 횟수. 센서 타격 중 노트가 있던 것만 */
  confusion: number[][];
  perLane: { lane: number; want: number; ok: number; wrong: number; miss: number; meanDelta: number | null; sdDelta: number | null; medH: number | null; medE: number | null }[];
  perHand: { hand: number; hits: number; ok: number; motionHz: number; medHSnare: number | null }[];
  /** BLE 지연 (받은 시각 - 보드 시각) 흩어짐: 가장 빠른 것 대비 */
  latency: { p50: number; p90: number; max: number } | null;
  stray: number;
  advice: string[];
}

export function analyze(s: Session): Analysis {
  const sensor = s.hits.filter((h) => h.sensor);
  const confusion = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
  for (const h of sensor) if (h.want !== undefined) confusion[h.want][h.cls]++;

  const perLane = [0, 2, 3, 4, 1].map((lane) => {
    const wantHits = sensor.filter((h) => h.want === lane);
    const ok = wantHits.filter((h) => h.cls === lane);
    const deltas = ok.map((h) => h.delta).filter((d): d is number => d !== undefined);
    const hs = wantHits.map((h) => h.h).filter((v): v is number => v !== undefined);
    const es = wantHits.map((h) => h.e).filter((v): v is number => v !== undefined);
    return {
      lane,
      want: wantHits.length,
      ok: ok.length,
      wrong: wantHits.length - ok.length,
      miss: s.misses.filter((m) => m.lane === lane).length,
      meanDelta: deltas.length ? round(mean(deltas)) : null,
      sdDelta: deltas.length > 1 ? round(sd(deltas)) : null,
      medH: hs.length ? round(median(hs), 1) : null,
      medE: es.length ? round(median(es), 1) : null,
    };
  });

  const dur = Math.max(1, (s.motion[s.motion.length - 1]?.t ?? 0) - (s.motion[0]?.t ?? 0)) / 1000;
  const perHand = [0, 1]
    .map((hand) => {
      const hh = sensor.filter((h) => h.hand === hand);
      const snareH = hh.filter((h) => h.want === 0 && h.h !== undefined).map((h) => h.h!);
      return {
        hand,
        hits: hh.length,
        ok: hh.filter((h) => h.want !== undefined && h.want === h.cls).length,
        motionHz: round(s.motion.filter((m) => m.hand === hand).length / dur, 1),
        medHSnare: snareH.length ? round(median(snareH), 1) : null,
      };
    })
    .filter((x) => x.hits > 0 || x.motionHz > 0);

  const lat = sensor.filter((h) => h.recv !== undefined && h.board !== undefined).map((h) => h.recv! - h.board!);
  let latency: Analysis['latency'] = null;
  if (lat.length >= 3) {
    const base = Math.min(...lat);
    const d = lat.map((x) => x - base).sort((a, b) => a - b);
    latency = { p50: round(d[Math.floor(d.length * 0.5)]), p90: round(d[Math.floor(d.length * 0.9)]), max: round(d[d.length - 1]) };
  }

  const advice: string[] = [];
  // 1) 좌우 밀림: 스네어를 노렸을 때 각도 중앙값
  for (const ph of perHand) {
    if (ph.medHSnare !== null && Math.abs(ph.medHSnare) >= 6) {
      advice.push(`${HAND_NAME[ph.hand]}: 스네어(정면)를 칠 때 스틱이 평균 ${Math.abs(ph.medHSnare)}° ${ph.medHSnare > 0 ? '왼쪽' : '오른쪽'}을 향함 → 정면 맞추기를 다시 하거나, 곡이 끝날 때 자동으로 고쳐짐`);
    }
  }
  // 2) 자주 헷갈린 쌍
  for (let w = 0; w < 5; w++)
    for (let c = 0; c < 5; c++) {
      if (w === c || confusion[w][c] < 3) continue;
      const tot = confusion[w].reduce((a, b) => a + b, 0);
      if (confusion[w][c] / tot < 0.15) continue;
      const hint =
        (w === 0 && (c === 2 || c === 3)) || (c === 0 && (w === 2 || w === 3))
          ? '좌우 구역 경계 문제 → 드럼 간격을 넓게(55°)로 해 보거나 정면 맞추기'
          : c === 4 || w === 4
            ? '위아래 경계 문제 → 크래시는 더 높이 / 다른 드럼은 더 낮게 치기'
            : '';
      advice.push(`${DRUM_NAME[w]}를 노렸는데 ${DRUM_NAME[c]}로 ${confusion[w][c]}번(${Math.round((confusion[w][c] / tot) * 100)}%) 읽힘${hint ? ' — ' + hint : ''}`);
    }
  // 3) 타이밍 흔들림
  const allD = sensor.map((h) => h.delta).filter((d): d is number => d !== undefined);
  if (allD.length >= 8 && Math.abs(mean(allD)) >= 25) advice.push(`평균 ${Math.round(Math.abs(mean(allD)))}ms ${mean(allD) > 0 ? '늦게' : '빨리'} 침 → 결과 화면의 "보정 적용"`);
  if (latency && latency.p90 > 40) advice.push(`블루투스 지연이 들쭉날쭉함(90% ${latency.p90}ms) → 보드를 가까이, 다른 블루투스 기기 끄기`);
  for (const ph of perHand) if (ph.motionHz > 0 && ph.motionHz < 18) advice.push(`${HAND_NAME[ph.hand]} 방향 데이터가 초당 ${ph.motionHz}개뿐(정상 25) → 블루투스가 끊기거나 몰림`);
  const stray = sensor.filter((h) => h.want === undefined).length;
  if (sensor.length >= 10 && stray / sensor.length > 0.25) advice.push(`노트가 없는 순간의 타격이 ${stray}번 — 박자보다 많이 치거나, 스틱 흔들림이 타격으로 잡힘(타격 감도)`);
  if (!advice.length && sensor.length >= 8) advice.push('크게 고칠 점 없음 👍');
  if (!sensor.length) advice.push('스틱 타격 기록이 없어요 (키보드 · 화면으로 친 곡은 방향 분석이 없음)');

  return { notes: s.notes, sensorHits: sensor.length, confusion, perLane, perHand, latency, stray, advice };
}

// ---------------------------------------------------------------------------
// 화면 · 내려받기
// ---------------------------------------------------------------------------
export function renderAnalysis(box: HTMLElement, s: Session): void {
  const a = analyze(s);
  const pct = (x: number, n: number) => (n ? `${Math.round((x / n) * 100)}%` : '—');
  const lanes = a.perLane
    .filter((l) => l.want + l.miss > 0)
    .map(
      (l) =>
        `<tr><td>${DRUM_NAME[l.lane]}</td><td>${l.ok}/${l.want}</td><td><b>${pct(l.ok, l.want)}</b></td><td>${l.miss}</td><td>${l.meanDelta ?? '—'}${l.sdDelta !== null ? ` ±${l.sdDelta}` : ''}</td><td>${l.medH ?? '—'}° / ${l.medE ?? '—'}°</td></tr>`,
    )
    .join('');
  const used = [0, 2, 3, 4, 1].filter((w) => a.confusion[w].some((x) => x > 0));
  const conf = used.length
    ? `<table class="dbg-t"><tr><th>노림 ↓ 읽힘 →</th>${[0, 2, 3, 4, 1].map((c) => `<th>${DRUM_NAME[c]}</th>`).join('')}</tr>${used
        .map((w) => `<tr><td>${DRUM_NAME[w]}</td>${[0, 2, 3, 4, 1].map((c) => `<td class="${w === c ? 'ok' : a.confusion[w][c] ? 'bad' : ''}">${a.confusion[w][c] || ''}</td>`).join('')}</tr>`)
        .join('')}</table>`
    : '';
  const hands = a.perHand.map((h) => `${HAND_NAME[h.hand]} 타격 ${h.hits} · 일치 ${pct(h.ok, h.hits)} · 방향 ${h.motionHz}Hz${h.medHSnare !== null ? ` · 스네어 때 ${h.medHSnare}°` : ''}`).join('<br>');
  box.innerHTML = `
    <h3>🔧 연주 분석 <small>개발자 모드</small></h3>
    <ul class="dbg-adv">${a.advice.map((x) => `<li>${x}</li>`).join('')}</ul>
    <p class="dbg-sum">노트 ${a.notes} · 스틱 타격 ${a.sensorHits} · 노트 없는 타격 ${a.stray}${a.latency ? ` · BLE 지연 흩어짐 50% ${a.latency.p50}ms / 90% ${a.latency.p90}ms / 최대 ${a.latency.max}ms` : ''}<br>${hands}</p>
    <table class="dbg-t"><tr><th>드럼</th><th>맞음/노림</th><th>일치</th><th>놓침</th><th>타이밍 ms</th><th>각도 좌우/위</th></tr>${lanes}</table>
    ${conf}
    <p class="dbg-note">일치 = 그 드럼 노트에 맞춰 친 스틱 타격 중 보드가 같은 드럼으로 읽은 비율. 각도 = 그 드럼을 노렸을 때 타격 순간 스틱 방향의 가운데 값(+ = 왼쪽 · 위).</p>
    <div class="dbg-act"><button data-dl="json">⬇ JSON (전체 기록)</button><button data-dl="csv">⬇ CSV (타격)</button><button data-dl="motion">⬇ CSV (방향)</button></div>`;
  for (const b of box.querySelectorAll<HTMLButtonElement>('[data-dl]')) b.addEventListener('click', () => download(s, b.dataset.dl as 'json' | 'csv' | 'motion'));
}

export function download(s: Session, kind: 'json' | 'csv' | 'motion'): void {
  const stamp = s.startedAt.replace(/[:.]/g, '-').slice(0, 19);
  let text: string;
  let name: string;
  if (kind === 'json') {
    text = JSON.stringify(s);
    name = `airband-${stamp}.json`;
  } else if (kind === 'csv') {
    const cols: (keyof HitRec)[] = ['t', 'hand', 'cls', 'want', 'judgement', 'delta', 'vel', 'h', 'e', 'motionAge', 'board', 'recv', 'sensor'];
    text = [cols.join(','), ...s.hits.map((h) => cols.map((c) => h[c] ?? '').join(','))].join('\n');
    name = `airband-${stamp}-hits.csv`;
  } else {
    text = ['t,hand,heading,elevation,zone,accelG', ...s.motion.map((m) => `${m.t},${m.hand},${m.h},${m.e},${m.zone},${m.g}`)].join('\n');
    name = `airband-${stamp}-motion.csv`;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------------------------------------------------------------------
// 실시간 표시 (개발자 모드일 때 화면 왼쪽 아래)
// ---------------------------------------------------------------------------
export class DevHud {
  private el: HTMLDivElement;
  private m: (MotionEvent | null)[] = [null, null];
  private count = [0, 0];
  private hz = [0, 0];
  private lastHit = '';

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'dbg-hud';
    document.body.append(this.el);
    setInterval(() => {
      this.hz = [...this.count];
      this.count = [0, 0];
      this.render();
    }, 1000);
  }

  motion(m: MotionEvent): void {
    const h = m.hand ?? 0;
    if (h > 1) return;
    this.m[h] = m;
    this.count[h]++;
  }

  hit(cls: number, hand: number, want?: number): void {
    this.lastHit = `${HAND_NAME[hand] ?? ''} ${DRUM_NAME[cls]}${want !== undefined ? (want === cls ? ' ✓' : ` ✗ (노림 ${DRUM_NAME[want]})`) : ''}`;
    this.render();
  }

  private render(): void {
    const rows = [0, 1]
      .filter((h) => this.m[h])
      .map((h) => {
        const m = this.m[h]!;
        return `${HAND_NAME[h]} 좌우 ${m.headingDeg.toFixed(1)}° 위 ${m.elevationDeg.toFixed(1)}° ${DRUM_NAME[m.zone] ?? m.zone} ${this.hz[h]}Hz`;
      });
    this.el.innerHTML = `🔧 ${rows.join('<br>') || '방향 데이터 없음'}${this.lastHit ? `<br>마지막 타격: ${this.lastHit}` : ''}`;
  }
}

// ---------------------------------------------------------------------------
function round(x: number, d = 0): number {
  const k = 10 ** d;
  return Math.round(x * k) / k;
}
function mean(a: number[]): number {
  return a.reduce((s, x) => s + x, 0) / a.length;
}
function sd(a: number[]): number {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}
