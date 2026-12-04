// 내 클래식 녹음 분석: 박 · 템포 변화 · 박자(2 · 3 · 4) · 마디 첫 박 · 셈여림 → 구간(조용히 · 크게 · 절정) · 미리 알림
//
// [한눈에 보기]
//   소리(모노, 11025Hz) ─ extractFeatures() ─▶ 프레임(20ms)마다
//        onset  : "새 음이 나온 정도" (스펙트럼이 커진 만큼의 합, log) — 현악처럼 부드럽게 시작하는 음도 잡힌다
//        low    : 낮은음(250Hz 아래)만의 onset — 마디 첫 박에 베이스 · 팀파니가 오는 경우가 많다
//        rmsDb  : 소리 크기 (dB)
//        chroma : 12음(도 ~ 시) 세기 — 화음이 바뀌는 곳 = 마디 첫 박일 가능성
//   ─ analyzeRecording() ─▶ ① 6초 창마다 자기상관으로 "그 부분의 템포" (클래식은 곡 안에서 템포가 많이 바뀐다)
//                           ② 동적 계획법 박 추적 (Ellis 2007): onset이 큰 곳 + 박 간격이 그 부분 템포에 가까운 것
//                           ③ 박자 · 첫 박: 박마다 화음 변화 · 강세 · 베이스를 보고 2 · 3 · 4 중 가장 뚜렷한 것
//   ─ layout() ─▶ 마디별 세기 · 템포 → 구간(여리게 / 보통 / 세게), 절정, 점점 세게, 느려짐(ritardando), 늘임표
//
// [설명] 이 파일은 DOM · 오디오 API를 쓰지 않는 순수 계산이다 → node로도 같은 코드를 시험할 수 있다.
//   리듬 게임의 analyzeAudio(rhythm/music.ts)는 드럼(킥 · 스네어 · 하이햇) 소리에 맞춰져 있어서
//   드럼이 없는 오케스트라 녹음에는 박이 잘 안 잡힌다. 그래서 클래식용으로 따로 만들었다.

export const FEAT_SR = 11025;
const WIN = 1024;
const HOP = 220; // 약 20ms
export const FEAT_HOP_MS = (HOP / FEAT_SR) * 1000;

export interface Features {
  hopMs: number;
  frames: number;
  onset: Float32Array;
  low: Float32Array;
  rmsDb: Float32Array;
  /** frames × 12 */
  chroma: Float32Array;
  durationMs: number;
}

export type Meter = 2 | 3 | 4;

export interface RecAnalysis {
  version: 1;
  durationMs: number;
  /** 박 시각 (ms, 녹음 기준). 소리가 나는 구간만 */
  beats: number[];
  /** 박 간격 중앙값으로 본 대표 템포 */
  bpm: number;
  meter: Meter;
  /** 자동으로 고른 박자 (사용자가 바꿔도 남겨 둔다) */
  meterAuto: Meter;
  /** 박자별 뚜렷함 점수 (화면 안내용) */
  meterScores: Record<Meter, number>;
  /** 첫 마디 첫 박이 beats의 몇 번째인지 (0 ~ meter-1). = 못갖춘마디 박 수 */
  phase: number;
}

// ---------------------------------------------------------------------------
// ① 특징 뽑기
// ---------------------------------------------------------------------------
/** 제자리 FFT (반지름 2, 길이 2의 거듭제곱) */
function makeFft(n: number) {
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  return (re: Float64Array, im: Float64Array) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let s = 0; s < n; s += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step];
          const wi = sin[k * step];
          const a = s + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  };
}

/**
 * 모노 PCM(FEAT_SR) → 프레임별 특징. 오래 걸리는 곡(15분 ≈ 4.5만 프레임)도 화면이 멈추지 않게 중간중간 양보한다.
 * onProgress(0~1)
 */
export async function extractFeatures(pcm: Float32Array, sr: number, onProgress?: (p: number) => void): Promise<Features> {
  if (sr !== FEAT_SR) throw new Error(`표본율 ${sr} ≠ ${FEAT_SR}`);
  const frames = Math.max(1, Math.floor((pcm.length - WIN) / HOP) + 1);
  const fft = makeFft(WIN);
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  const hann = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN);
  const nb = WIN / 2;
  const binHz = sr / WIN;
  const kMax = Math.min(nb, Math.round(5000 / binHz));
  const kLow = Math.round(250 / binHz);
  // 12음: 55Hz ~ 2kHz 칸만 음 이름으로
  const pcOf = new Int8Array(nb).fill(-1);
  for (let k = 1; k < nb; k++) {
    const f = k * binHz;
    if (f < 55 || f > 2000) continue;
    const midi = 69 + 12 * Math.log2(f / 440);
    pcOf[k] = ((Math.round(midi) % 12) + 12) % 12;
  }
  const onset = new Float32Array(frames);
  const low = new Float32Array(frames);
  const rmsDb = new Float32Array(frames);
  const chroma = new Float32Array(frames * 12);
  let prev = new Float64Array(nb);
  let cur = new Float64Array(nb);
  for (let f = 0; f < frames; f++) {
    const o = f * HOP;
    let e = 0;
    for (let i = 0; i < WIN; i++) {
      const x = pcm[o + i] ?? 0;
      re[i] = x * hann[i];
      im[i] = 0;
    }
    // 크기는 가운데 HOP 구간의 실제 에너지
    for (let i = (WIN - HOP) >> 1, end = i + HOP; i < end; i++) {
      const x = pcm[o + i] ?? 0;
      e += x * x;
    }
    rmsDb[f] = 10 * Math.log10(e / HOP + 1e-10);
    fft(re, im);
    let flux = 0;
    let lf = 0;
    for (let k = 1; k < nb; k++) {
      const m2 = re[k] * re[k] + im[k] * im[k];
      const lm = Math.log1p(100 * Math.sqrt(m2));
      cur[k] = lm;
      const d = lm - prev[k];
      if (d > 0 && k < kMax) {
        flux += d;
        if (k <= kLow) lf += d;
      }
      const pc = pcOf[k];
      if (pc >= 0) chroma[f * 12 + pc] += m2;
    }
    onset[f] = f === 0 ? 0 : flux;
    low[f] = f === 0 ? 0 : lf;
    const t = prev;
    prev = cur;
    cur = t;
    if (f % 3000 === 2999) {
      onProgress?.(f / frames);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  normalizeOnset(onset);
  normalizeOnset(low);
  onProgress?.(1);
  return { hopMs: FEAT_HOP_MS, frames, onset, low, rmsDb, chroma, durationMs: (pcm.length / sr) * 1000 };
}

/** 주변(약 1초) 평균을 빼고 0 아래는 자르고, 표준편차로 나눈다 → 곡 전체가 같은 눈금 */
function normalizeOnset(x: Float32Array): void {
  const n = x.length;
  const R = 25;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i];
  const out = new Float32Array(n);
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - R);
    const b = Math.min(n, i + R + 1);
    const v = Math.max(0, x[i] - (pre[b] - pre[a]) / (b - a));
    out[i] = v;
    s2 += v * v;
  }
  const sd = Math.sqrt(s2 / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) x[i] = out[i] / sd;
}

// ---------------------------------------------------------------------------
// ② 박 찾기
// ---------------------------------------------------------------------------
const LAG_MIN = Math.round(60000 / 200 / FEAT_HOP_MS); // 200 BPM
const LAG_MAX = Math.round(60000 / 40 / FEAT_HOP_MS); // 40 BPM
const TWIN = 300; // 6초 창
const THOP = 25; // 0.5초마다

/** 창마다 템포 세기 (자기상관 + 두 배 간격 보강). 행 = 창, 열 = 간격(프레임) */
function tempogram(o: Float32Array): { rows: Float32Array[]; centers: number[] } {
  const rows: Float32Array[] = [];
  const centers: number[] = [];
  const n = o.length;
  for (let s = 0; s + TWIN <= Math.max(n, TWIN); s += THOP) {
    const e = Math.min(n, s + TWIN);
    let mean = 0;
    for (let i = s; i < e; i++) mean += o[i];
    mean /= Math.max(1, e - s);
    const ac = new Float32Array(2 * LAG_MAX + 2);
    let a0 = 1e-9;
    for (let i = s; i < e; i++) a0 += (o[i] - mean) ** 2;
    for (let l = LAG_MIN; l <= 2 * LAG_MAX + 1; l++) {
      let r = 0;
      for (let i = s; i + l < e; i++) r += (o[i] - mean) * (o[i + l] - mean);
      ac[l] = r / a0;
    }
    const row = new Float32Array(LAG_MAX + 1);
    for (let l = LAG_MIN; l <= LAG_MAX; l++) row[l] = Math.max(0, ac[l]) + 0.5 * Math.max(0, ac[2 * l]);
    rows.push(row);
    centers.push(s + (e - s) / 2);
    if (e >= n) break;
  }
  return { rows, centers };
}

/** 클래식에서 흔한 템포(약 100 BPM) 쪽을 조금 더 믿는다 */
const tempoPrior = (lag: number) => Math.exp(-0.5 * (Math.log2(60000 / (lag * FEAT_HOP_MS) / 100) / 0.9) ** 2);

/**
 * 창마다 템포(1박 간격, 프레임)를 비터비로 이어 고른다: 그 창에서 뚜렷한 간격 + 앞 창과 비슷한 간격.
 * bpmHint가 있으면 그 근처(±25%)만 본다 (BPM ×2 · ÷2 고치기).
 */
function localPeriods(o: Float32Array, bpmHint?: number): { period: Float32Array; globalLag: number } {
  const { rows, centers } = tempogram(o);
  let lo = LAG_MIN;
  let hi = LAG_MAX;
  if (bpmHint) {
    const l = 60000 / bpmHint / FEAT_HOP_MS;
    lo = Math.max(LAG_MIN, Math.floor(l / 1.25));
    hi = Math.min(LAG_MAX, Math.ceil(l * 1.25));
  }
  // 곡 전체 대표 간격
  const sum = new Float64Array(LAG_MAX + 1);
  for (const r of rows) for (let l = lo; l <= hi; l++) sum[l] += r[l];
  let g = lo;
  for (let l = lo; l <= hi; l++) if (sum[l] * tempoPrior(l) > sum[g] * tempoPrior(g)) g = l;
  // 대표 간격의 2/3 ~ 1.5배 안에서 창마다 비터비
  const sLo = Math.max(lo, Math.floor(g / 1.5));
  const sHi = Math.min(hi, Math.ceil(g * 1.5));
  const S = sHi - sLo + 1;
  const W = rows.length;
  const score = new Float64Array(S);
  const back = new Int16Array(W * S);
  const LAMBDA = 25;
  for (let w = 0; w < W; w++) {
    const r = rows[w];
    let mx = 1e-9;
    for (let l = sLo; l <= sHi; l++) mx = Math.max(mx, r[l]);
    const next = new Float64Array(S);
    for (let j = 0; j < S; j++) {
      const lj = sLo + j;
      const emit = r[lj] / mx - 0.3 * Math.log2(lj / g) ** 2;
      if (w === 0) {
        next[j] = emit;
        continue;
      }
      let best = -Infinity;
      let bi = 0;
      for (let i = Math.max(0, j - 6); i <= Math.min(S - 1, j + 6); i++) {
        const v = score[i] - LAMBDA * Math.log2(lj / (sLo + i)) ** 2;
        if (v > best) {
          best = v;
          bi = i;
        }
      }
      next[j] = best + emit;
      back[w * S + j] = bi;
    }
    score.set(next);
  }
  const path = new Int32Array(W);
  let j = 0;
  for (let i = 1; i < S; i++) if (score[i] > score[j]) j = i;
  for (let w = W - 1; w >= 0; w--) {
    path[w] = j;
    j = back[w * S + j];
  }
  // 정수 간격 → 포물선 보간으로 소수, 5창 중앙값으로 고르게
  const lagW = Array.from(path, (p, w) => {
    const l = sLo + p;
    const r = rows[w];
    const a = r[l - 1] ?? 0;
    const b = r[l];
    const c = r[l + 1] ?? 0;
    const den = a - 2 * b + c;
    const d = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
    return l + d;
  });
  const smooth = lagW.map((_, i) => median(lagW.slice(Math.max(0, i - 2), i + 3)));
  const period = new Float32Array(o.length);
  for (let f = 0, w = 0; f < o.length; f++) {
    while (w < centers.length - 1 && centers[w + 1] < f) w++;
    if (f <= centers[0] || w >= centers.length - 1) period[f] = smooth[Math.min(w, smooth.length - 1)];
    else {
      const u = (f - centers[w]) / (centers[w + 1] - centers[w]);
      period[f] = smooth[w] * (1 - u) + smooth[w + 1] * u;
    }
  }
  return { period, globalLag: g };
}

/** 동적 계획법 박 추적: 박 = onset이 큰 곳, 박 사이 간격은 그 부분 템포에 가깝게 */
function trackBeats(o: Float32Array, period: Float32Array, tightness = 80): number[] {
  const n = o.length;
  const C = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    const P = period[t];
    const a = Math.max(0, Math.round(t - 2 * P));
    const b = Math.round(t - P / 2);
    let best = 0; // 앞 박 없이 새로 시작 (곡 처음)
    let bi = -1;
    for (let s = a; s <= b; s++) {
      const v = C[s] - tightness * Math.log((t - s) / P) ** 2;
      if (v > best) {
        best = v;
        bi = s;
      }
    }
    C[t] = o[t] + best;
    back[t] = bi;
  }
  // 끝: 마지막 한 박 길이 안에서 점수가 가장 큰 곳
  const P = period[n - 1] || 30;
  let end = n - 1;
  for (let t = Math.max(0, Math.round(n - 1 - P)); t < n; t++) if (C[t] > C[end]) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]) beats.push(t);
  return beats.reverse();
}

// ---------------------------------------------------------------------------
// ③ 박자 · 첫 박
// ---------------------------------------------------------------------------
/** 박마다 "마디 첫 박다움": 화음이 바뀜 + 강세 + 낮은음 */
function downbeatness(f: Features, beatFrames: number[]): number[] {
  const n = beatFrames.length;
  const chroma: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const a = beatFrames[i];
    const b = Math.max(a + 1, beatFrames[i + 1] ?? a + 25);
    const c = new Float64Array(12);
    for (let fr = a; fr < Math.min(b, f.frames); fr++) for (let p = 0; p < 12; p++) c[p] += Math.sqrt(f.chroma[fr * 12 + p]);
    const norm = Math.hypot(...c) || 1;
    for (let p = 0; p < 12; p++) c[p] /= norm;
    chroma.push(c);
  }
  const near = (x: Float32Array, fr: number) => {
    let m = 0;
    for (let k = Math.max(0, fr - 2); k <= Math.min(x.length - 1, fr + 2); k++) m = Math.max(m, x[k]);
    return m;
  };
  const h = chroma.map((c, i) => (i === 0 ? 0 : 1 - c.reduce((s, v, p) => s + v * chroma[i - 1][p], 0)));
  const a = beatFrames.map((fr) => near(f.onset, fr));
  const l = beatFrames.map((fr) => near(f.low, fr));
  const z = (xs: number[]) => {
    const m = mean(xs);
    const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1;
    return xs.map((x) => (x - m) / sd);
  };
  const [zh, za, zl] = [z(h), z(a), z(l)];
  return zh.map((v, i) => v + 0.5 * za[i] + 0.7 * zl[i]);
}

/** 박자 m에서 가장 뚜렷한 첫 박 위치와 점수(t 통계량: 첫 박 평균 - 나머지 평균) */
function meterScore(d: number[], m: number): { phase: number; score: number } {
  let best = { phase: 0, score: -Infinity };
  for (let p = 0; p < m; p++) {
    const on: number[] = [];
    const off: number[] = [];
    d.forEach((v, i) => ((i - p) % m === 0 ? on : off).push(v));
    if (on.length < 4 || off.length < 4) continue;
    const mo = mean(on);
    const mf = mean(off);
    const sd = Math.sqrt((mean(on.map((x) => (x - mo) ** 2)) * on.length + mean(off.map((x) => (x - mf) ** 2)) * off.length) / d.length) || 1;
    const s = (mo - mf) / (sd * Math.sqrt(1 / on.length + 1 / off.length));
    if (s > best.score) best = { phase: p, score: s };
  }
  return best;
}

/** 박자를 사용자가 바꾸면 첫 박 위치만 다시 */
export function phaseFor(f: Features, a: RecAnalysis, meter: Meter): number {
  const frames = a.beats.map((ms) => Math.round(ms / f.hopMs));
  return meterScore(downbeatness(f, frames), meter).phase;
}

// ---------------------------------------------------------------------------
// 전체 분석
// ---------------------------------------------------------------------------
export function analyzeRecording(f: Features, opts: { bpmHint?: number; meter?: Meter } = {}): RecAnalysis {
  const { period } = localPeriods(f.onset, opts.bpmHint);
  let frames = trackBeats(f.onset, period);
  // 소리가 나는 구간만: 곡에서 큰 소리(상위 5%)보다 35dB 작은 곳은 "아직 / 이미 조용함"
  const loud = quantile(Array.from(f.rmsDb), 0.95);
  const thr = loud - 35;
  let s0 = 0;
  while (s0 < f.frames && f.rmsDb[s0] < thr) s0++;
  let s1 = f.frames - 1;
  while (s1 > 0 && f.rmsDb[s1] < thr) s1--;
  frames = frames.filter((fr) => fr >= s0 - 5 && fr <= s1);
  const beats = frames.map((fr) => fr * f.hopMs);
  const gaps = beats.slice(1).map((t, i) => t - beats[i]);
  const bpm = gaps.length ? 60000 / median(gaps) : 100;
  const d = downbeatness(f, frames);
  const scores = { 2: meterScore(d, 2), 3: meterScore(d, 3), 4: meterScore(d, 4) } as Record<Meter, { phase: number; score: number }>;
  // 4박은 2박의 점수도 높게 나온다(1 · 3박이 둘 다 강함). 4박이 2박보다 뚜렷하게 높을 때만 4박
  let meterAuto: Meter = scores[3].score > Math.max(scores[2].score, scores[4].score) ? 3 : scores[4].score > scores[2].score * 1.05 ? 4 : 2;
  if (!Number.isFinite(scores[meterAuto].score)) meterAuto = 4;
  const meter = opts.meter ?? meterAuto;
  return {
    version: 1,
    durationMs: f.durationMs,
    beats,
    bpm,
    meter,
    meterAuto,
    meterScores: { 2: round2(scores[2].score), 3: round2(scores[3].score), 4: round2(scores[4].score) },
    phase: scores[meter].phase,
  };
}

// ---------------------------------------------------------------------------
// 구간 · 미리 알림
// ---------------------------------------------------------------------------
export type SectionKind = 'quiet' | 'mid' | 'loud';
export interface Section {
  kind: SectionKind;
  /** 시작 · 끝 마디 (0부터, 끝은 포함 안 함) */
  bar0: number;
  bar1: number;
  label: string;
}
export type CueKind = 'loud' | 'quiet' | 'climax' | 'cresc' | 'dim' | 'rit' | 'accel' | 'fermata';
export interface Cue {
  bar: number;
  kind: CueKind;
  text: string;
}
export interface Bar {
  /** 이 마디 첫 박 번호 (beats 기준) */
  beat: number;
  startMs: number;
  /** 세기 0(곡에서 가장 여림) ~ 1(가장 셈) */
  loud: number;
  /** 원래 녹음 템포 */
  bpm: number;
}
export interface Layout {
  bars: Bar[];
  sections: Section[];
  cues: Cue[];
  /** 박마다 세기 0~1 */
  beatLoud: number[];
  /** 박마다 원래 템포 (BPM, 앞뒤 2박 평균) */
  beatBpm: number[];
}

const KIND_LABEL: Record<SectionKind, string> = { quiet: '여리게 (p)', mid: '보통 (mf)', loud: '세게 (f)' };
export const CUE_TEXT: Record<CueKind, string> = {
  loud: '크게!',
  quiet: '조용히',
  climax: '절정 ★',
  cresc: '점점 세게 (crescendo)',
  dim: '점점 여리게 (diminuendo)',
  rit: '느려짐 (ritardando)',
  accel: '빨라짐 (accelerando)',
  fermata: '늘임 · 멈춤 (fermata)',
};

export function layout(f: Pick<Features, 'rmsDb' | 'hopMs'>, a: RecAnalysis): Layout {
  const B = a.beats;
  const n = B.length;
  // 박마다 세기 (dB 평균) → 곡 안에서 5% ~ 95% 범위를 0~1로
  const beatDb = B.map((t, i) => {
    const f0 = Math.round(t / f.hopMs);
    const f1 = Math.max(f0 + 1, Math.round((B[i + 1] ?? t + 500) / f.hopMs));
    let s = 0;
    let c = 0;
    for (let fr = f0; fr < Math.min(f1, f.rmsDb.length); fr++, c++) s += 10 ** (f.rmsDb[fr] / 10);
    return 10 * Math.log10(s / Math.max(1, c) + 1e-10);
  });
  const lo = quantile(beatDb, 0.05);
  const hi = quantile(beatDb, 0.95);
  const beatLoud = beatDb.map((v) => clamp01((v - lo) / Math.max(1, hi - lo)));
  const gaps = B.map((t, i) => (B[i + 1] ?? t + (t - (B[i - 1] ?? t - 600))) - t);
  const beatBpm = gaps.map((_, i) => 60000 / mean(gaps.slice(Math.max(0, i - 2), i + 3)));

  // 마디
  const m = a.meter;
  const bars: Bar[] = [];
  for (let b = a.phase; b < n; b += m) {
    const idx = Array.from({ length: Math.min(m, n - b) }, (_, k) => b + k);
    const barMs = (B[Math.min(n - 1, b + m)] - B[b]) || gaps[b] * m;
    bars.push({ beat: b, startMs: B[b], loud: mean(idx.map((i) => beatLoud[i])), bpm: (60000 * Math.min(m, n - 1 - b)) / Math.max(1, barMs) || beatBpm[b] });
  }
  const nb = bars.length;
  // 세기: 앞뒤 1마디와 평균 (한 마디만 튀는 건 구간으로 안 본다)
  const sm = bars.map((_, i) => mean(bars.slice(Math.max(0, i - 1), i + 2).map((x) => x.loud)));
  const kindOf = (v: number): SectionKind => (v < 0.38 ? 'quiet' : v > 0.68 ? 'loud' : 'mid');
  // 같은 종류가 이어지는 구간, 4마디보다 짧으면 앞 구간에 붙인다
  const runs: Section[] = [];
  sm.forEach((v, i) => {
    const k = kindOf(v);
    const last = runs[runs.length - 1];
    if (last && last.kind === k) last.bar1 = i + 1;
    else runs.push({ kind: k, bar0: i, bar1: i + 1, label: '' });
  });
  const sections: Section[] = [];
  for (const r of runs) {
    const last = sections[sections.length - 1];
    if (last && (r.bar1 - r.bar0 < 4 || last.kind === r.kind)) last.bar1 = r.bar1;
    else if (!last && r.bar1 - r.bar0 < 4 && runs.length > 1) sections.push({ ...r }); // 첫 구간은 짧아도 둔다
    else sections.push({ ...r });
  }
  // 붙이다 보니 앞 구간이 4마디 미만이면 다음과 합침
  for (let i = 0; i < sections.length - 1; i++) {
    if (sections[i].bar1 - sections[i].bar0 < 4) {
      sections[i + 1].bar0 = sections[i].bar0;
      sections.splice(i, 1);
      i--;
    }
  }
  // 구간 종류는 구간 평균으로 다시
  for (const s of sections) s.kind = kindOf(mean(sm.slice(s.bar0, s.bar1)));
  // 같은 종류가 붙어 있으면 합침
  for (let i = sections.length - 1; i > 0; i--) {
    if (sections[i].kind === sections[i - 1].kind) {
      sections[i - 1].bar1 = sections[i].bar1;
      sections.splice(i, 1);
    }
  }
  sections.forEach((s, i) => (s.label = `${String.fromCharCode(65 + (i % 26))} · ${KIND_LABEL[s.kind]}`));

  // 미리 알림
  const cues: Cue[] = [];
  for (let i = 1; i < sections.length; i++) {
    const s = sections[i];
    const prev = sections[i - 1];
    const up = s.kind === 'loud' || (s.kind === 'mid' && prev.kind === 'quiet');
    cues.push({ bar: s.bar0, kind: up ? 'loud' : 'quiet', text: up ? `크게! (${s.kind === 'loud' ? 'f' : 'mf'})` : `조용히 (${s.kind === 'quiet' ? 'p' : 'mf'})` });
    // 커지기 전 4~8마디가 꾸준히 커지면 "점점 세게"
    const from = Math.max(prev.bar0, s.bar0 - 8);
    if (up && s.bar0 - from >= 3 && sm[s.bar0 - 1] - sm[from] > 0.18) cues.push({ bar: from, kind: 'cresc', text: CUE_TEXT.cresc });
    if (!up && s.bar0 - from >= 3 && sm[from] - sm[s.bar0 - 1] > 0.18) cues.push({ bar: from, kind: 'dim', text: CUE_TEXT.dim });
  }
  // 절정: 곡에서 가장 센 곳 최대 3개 (서로 16마디 이상 떨어진 봉우리)
  const peaks = sm
    .map((v, i) => ({ v, i }))
    .filter(({ v, i }) => v > 0.82 && sm.slice(Math.max(0, i - 6), i + 7).every((u) => u <= v))
    .sort((x, y) => y.v - x.v);
  const climax: number[] = [];
  for (const p of peaks) if (climax.length < 3 && climax.every((c) => Math.abs(c - p.i) >= 16)) climax.push(p.i);
  for (const c of climax) cues.push({ bar: c, kind: 'climax', text: CUE_TEXT.climax });
  // 템포: 다음 3마디 템포가 모두 앞 8마디 중앙값보다 15% 넘게 느리면 ritardando, 빠르면 accelerando
  //   (한두 마디 흔들림은 연주자의 숨 · 루바토라 알리지 않는다), 박 하나가 1.8배 넘게 길면 늘임표
  let lastTempoCue = -12;
  for (let i = 6; i < nb - 3; i++) {
    if (i - lastTempoCue < 12) continue;
    const ref = median(bars.slice(Math.max(0, i - 8), i).map((b) => b.bpm));
    const rs = bars.slice(i, i + 3).map((b) => b.bpm / ref);
    if (rs.every((r) => r < 0.85)) {
      cues.push({ bar: i, kind: 'rit', text: CUE_TEXT.rit });
      lastTempoCue = i;
    } else if (rs.every((r) => r > 1.15)) {
      // 느려진 뒤 다시 빨라지는 건 "원래 빠르기로"
      const back = cues.some((c) => c.kind === 'rit' && i - c.bar <= 20);
      cues.push({ bar: i, kind: 'accel', text: back ? '원래 빠르기로 (a tempo)' : CUE_TEXT.accel });
      lastTempoCue = i;
    }
  }
  for (let i = 0; i < nb; i++) {
    const b0 = bars[i].beat;
    for (let k = b0; k < Math.min(n - 1, b0 + m); k++) {
      const local = median(gaps.slice(Math.max(0, k - 6), k));
      if (k > 6 && gaps[k] > 1.8 * local && !cues.some((c) => c.kind === 'fermata' && Math.abs(c.bar - i) < 4)) {
        cues.push({ bar: i, kind: 'fermata', text: CUE_TEXT.fermata });
        break;
      }
    }
  }
  cues.sort((x, y) => x.bar - y.bar);
  return { bars, sections, cues, beatLoud, beatBpm };
}

/** 녹음 시각(ms) → 박 위치 (소수). 첫 박 전 · 마지막 박 뒤는 가까운 박 간격으로 이어 간다 */
export function beatOfMs(beats: number[], ms: number): number {
  const n = beats.length;
  if (n < 2) return 0;
  if (ms <= beats[0]) return (ms - beats[0]) / (beats[1] - beats[0]);
  if (ms >= beats[n - 1]) return n - 1 + (ms - beats[n - 1]) / (beats[n - 1] - beats[n - 2]);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (beats[mid] <= ms) lo = mid;
    else hi = mid;
  }
  return lo + (ms - beats[lo]) / (beats[hi] - beats[lo]);
}

/** 박 위치 → 녹음 시각(ms) */
export function msOfBeat(beats: number[], b: number): number {
  const n = beats.length;
  if (n < 2) return 0;
  if (b <= 0) return beats[0] + b * (beats[1] - beats[0]);
  if (b >= n - 1) return beats[n - 1] + (b - (n - 1)) * (beats[n - 1] - beats[n - 2]);
  const i = Math.floor(b);
  return beats[i] + (b - i) * (beats[i + 1] - beats[i]);
}

function median(xs: number[]): number {
  return quantile(xs, 0.5);
}
function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}
function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
}
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const round2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : 0);
