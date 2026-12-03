// 검도 기술 알아보기: 스틱(죽도) 방향 기록 → 머리 · 손목 · 허리 · 찌름 + 격자 품질(심판 깃발)
//
// [한눈에 보기]
//   보드 모션 패킷(25Hz: 좌우 h · 위아래 e · 40ms 최대 가속도 g) ─┐
//   보드 타격 패킷(휘두름 끝 = 가속도 봉우리) ────────────────────┼─▶ SwingDetector ─▶ onSwing(기술, 세기, 품질)
//   회전 속도(각도 변화 / 시간)가 빨라졌다가 멈춘 순간 ─────────────┘                └▶ onZanshin(잔심 성공)
//
// [설명] 기준 자세 = 중단세(中段勢)
//   "정면 맞추기"를 중단세(칼끝이 상대 목을 겨눔)에서 하면 그 방향이 h = 0, e = 0 이다.  h + = 왼쪽, e + = 위.
//
// [설명] 기술 구별 = 칼끝이 "어디서 멈췄나" + "어떻게 움직였나"   (실제 검도의 타격 부위 기준)
//   머리(面)  : 머리 위로 크게 들었다가(振りかぶり) 곧게 내려, 상대 머리 높이(중단세보다 조금 위 ~ 수평)에서 멈춤
//   손목(小手): 작게 들었다가 곧게 내려, 상대 손목 높이(중단세보다 아래)에서 멈춤
//   허리(胴)  : 들었다가 손목을 돌려 비스듬히, 상대 허리(옆 아래)에서 멈춤 — 좌우로 크게 비껴 멈춘다
//   찌름(突き): 각도는 거의 그대로, 앞으로 쭉 (가속도만 크다)
//
// [설명] 격자 품질 = 심판 깃발 (검도 경기는 심판 3명 중 2명이 깃발을 들면 한판)
//   ① 크게 들기 : 내려치기 전에 칼끝을 충분히 들었나 (머리 30° · 손목/허리 15° 이상)
//   ② 칼 속도   : 회전 속도 또는 가속도가 충분한가 (힘없이 툭 대면 X)
//   ③ 바른 부위 : 그 기술의 부위에서 칼끝이 멈췄나 (너무 내려가거나 흔들리면 X)
//   + 잔심(殘心): 친 뒤 1.5초 안에 다시 중단세로 돌아와 겨누면 보너스
//   + 기합(氣合): 마이크를 켜면, 칠 때 "머리!" 하고 소리친 것도 본다 (main.ts)

export type Tech = 'men' | 'kote' | 'do' | 'tsuki';

export const TECH_INFO: Record<Tech, { name: string; hanja: string; how: string; key: string; color: string; arrow: string; shout: string }> = {
  men: { name: '머리', hanja: '面', how: '머리 위로 크게 들었다가 곧게 내려 머리 높이에서 멈춤', key: '↑ 또는 W', color: '#ef4444', arrow: '⬇', shout: '머리!' },
  kote: { name: '손목', hanja: '小手', how: '작게 들어 곧게 내려 손목 높이(조금 아래)에서 멈춤', key: '↓ 또는 S', color: '#f59e0b', arrow: '↓', shout: '손목!' },
  do: { name: '허리', hanja: '胴', how: '들었다가 비스듬히 옆 아래(허리)로 베어 멈춤', key: '← → 또는 A D', color: '#3b82f6', arrow: '↘', shout: '허리!' },
  tsuki: { name: '찌름', hanja: '突き', how: '중단세 그대로 칼끝을 앞으로 쭉', key: '스페이스', color: '#a855f7', arrow: '●', shout: '찌름!' },
};

export interface MotionSample {
  t: number; // performance.now() ms
  h: number;
  e: number;
  g: number; // 가속도 크기 (g)
}

export interface Quality {
  lift: boolean; // ① 크게 들기
  speed: boolean; // ② 칼 속도
  target: boolean; // ③ 바른 부위
}

export interface Swing {
  tech: Tech;
  /** 0~1 세기 */
  power: number;
  t: number;
  quality: Quality;
  /** 판단 근거 (화면 디버그 · 시험용) */
  info: { lift: number; de: number; dh: number; endE: number; endH: number; rate: number; g: number };
}

/** 휘두르기 직전 몇 ms를 볼지 (들어 올리기까지 포함하도록 넉넉히) */
const WINDOW_MS = 650;
/** 한 번 휘두르면 이 시간 동안은 다시 안 잡는다 (되돌아오는 동작 무시) */
const COOLDOWN_MS = 380;
/** 가속도로 잡을 때의 기준 (g, 중력 1g 포함) */
const ACCEL_TRIGGER_G = 1.9;
/** 회전 속도로 잡을 때: 이만큼 빨라졌다가(°/s) */
const RATE_FAST = 170;
/** 이 아래로 느려지면 "멈춤" = 휘두름 끝 */
const RATE_STOP = 70;

/** 중단세 범위: 칼끝이 정면 근처 */
export const isChudan = (h: number, e: number) => Math.abs(h) < 16 && e > -14 && e < 22;

const rateOf = (a: MotionSample, b: MotionSample) => Math.hypot(b.h - a.h, b.e - a.e) / Math.max(0.02, (b.t - a.t) / 1000);

/**
 * 창 안의 방향 기록 → 기술 + 품질. 순수 함수 (시험용으로 따로 꺼냄).
 * @returns 기술을 알 수 없으면 null (거의 안 움직임)
 */
export function classify(win: MotionSample[]): Omit<Swing, 't'> | null {
  if (win.length < 2) return null;
  const first = win[0];
  const end = win[win.length - 1];
  // 내려치기 시작점 = 끝점 앞에서 가장 높이 든 곳 (振りかぶり)
  let top = first;
  for (const p of win.slice(0, -1)) if (p.e > top.e) top = p;
  const lift = top.e - Math.min(first.e, 10); // 처음(대개 중단세)보다 얼마나 들었나
  const de = end.e - top.e; // 내려친 양 (음수)
  const dh = end.h - top.h;
  const hs = win.map((p) => p.h);
  const hSpan = Math.max(...hs) - Math.min(...hs);
  let rate = 0;
  for (let i = 1; i < win.length; i++) rate = Math.max(rate, rateOf(win[i - 1], win[i]));
  const g = Math.max(...win.map((p) => p.g));
  const rot = Math.max(Math.hypot(dh, de), hSpan);
  const power = Math.max(0.15, Math.min(1, (g - 1) / 2.2 + rate / 900));
  const speed = rate >= 300 || g >= 2.0;
  const info = { lift, de, dh, endE: end.e, endH: end.h, rate, g };

  // 찌름: 칼끝 각도는 거의 그대로인데 앞으로 세게 (중단세 근처에서)
  if (rot < 18 && lift < 15) {
    if (g < 1.45) return null;
    return { tech: 'tsuki', power, quality: { lift: true, speed: g >= 1.8, target: isChudan(end.h, end.e) }, info };
  }
  if (rot < 12) return null;

  // 허리: 옆 아래로 비껴 멈춤 (좌우로 크게 움직였고, 머리 높이보다 아래에서 끝)
  const side = Math.max(Math.abs(end.h), Math.abs(dh));
  if (side >= 20 && end.e < 12 && side >= Math.abs(de) * 0.45) {
    return { tech: 'do', power, quality: { lift: lift >= 15, speed, target: side >= 25 && end.e > -55 && end.e < 5 }, info };
  }
  // 위에서 아래로: 멈춘 높이로 머리 / 손목
  if (de <= -10 || lift >= 20) {
    if (end.e >= -9) return { tech: 'men', power, quality: { lift: lift >= 30, speed, target: end.e <= 30 && Math.abs(end.h) < 18 }, info };
    return { tech: 'kote', power, quality: { lift: lift >= 12, speed, target: end.e > -40 && Math.abs(end.h) < 20 }, info };
  }
  // 위로 올려 치기 같은 애매한 동작: 좌우가 크면 허리, 아니면 머리
  return side >= Math.abs(de)
    ? { tech: 'do', power, quality: { lift: false, speed, target: false }, info }
    : { tech: 'men', power, quality: { lift: false, speed, target: false }, info };
}

/** 쉬운 모드에서 휘두름으로 보는 마지막 구간 (ms) — 그 앞의 들어 올리기는 빼고 베는 순간만 본다 */
const SIMPLE_SEG_MS = 320;
/** 쉬운 모드: 이만큼(°)은 움직여야 휘두름 */
const SIMPLE_MIN_DEG = 20;
/** 쉬운 모드: 베는 순간 회전 속도가 이만큼(°/s)은 돼야 휘두름 — 옆으로 천천히 칼을 가져가는 준비 동작은 무시 */
const SIMPLE_MIN_RATE = 220;

/**
 * 쉬운 모드 (2026-12-02, 사용자 요청 "머리는 세로로 휘두르면, 허리는 가로로 베면"):
 *   기술은 머리 · 허리 두 개뿐. 베는 순간(마지막 0.32초)에 칼끝이 위아래로 더 움직였으면 머리, 좌우로 더 움직였으면 허리.
 *   멈춘 높이 · 들어 올린 높이는 안 본다. 품질은 늘 통과.
 */
export function classifySimple(win: MotionSample[]): Omit<Swing, 't'> | null {
  if (win.length < 2) return null;
  const end = win[win.length - 1];
  let seg = win.filter((p) => p.t >= end.t - SIMPLE_SEG_MS);
  if (seg.length < 3) seg = win.slice(-4);
  const hs = seg.map((p) => p.h);
  const es = seg.map((p) => p.e);
  const hSpan = Math.max(...hs) - Math.min(...hs);
  const eSpan = Math.max(...es) - Math.min(...es);
  if (Math.max(hSpan, eSpan) < SIMPLE_MIN_DEG) return null;
  let rate = 0;
  for (let i = 1; i < seg.length; i++) rate = Math.max(rate, rateOf(seg[i - 1], seg[i]));
  if (rate < SIMPLE_MIN_RATE) return null;
  const g = Math.max(...win.map((p) => p.g));
  const power = Math.max(0.15, Math.min(1, (g - 1) / 2.2 + rate / 900));
  const top = seg.reduce((a, p) => (p.e > a.e ? p : a), seg[0]);
  const info = { lift: top.e - seg[0].e, de: end.e - top.e, dh: end.h - seg[0].h, endE: end.e, endH: end.h, rate, g };
  const quality = { lift: true, speed: true, target: true };
  return { tech: hSpan > eSpan * 1.1 ? 'do' : 'men', power, quality, info };
}

export class SwingDetector {
  onSwing: (s: Swing) => void = () => {};
  /** 쉬운 모드 (머리 = 세로, 허리 = 가로) */
  simple = true;
  /** 친 뒤 중단세로 돌아와 0.3초 겨눔 (잔심) */
  onZanshin: (t: number) => void = () => {};
  /** 지금 중단세인지 (자세 표시용) */
  chudan = false;
  private log: MotionSample[] = [];
  private lastAt = -Infinity;
  private fast = false; // 회전이 빨라진 상태 (휘두르는 중)
  private fastFrom: MotionSample | null = null; // 빨라지기 직전 자세 (들어 올리는 중인지 내려치는 중인지 보려고)
  private pendingT: number | null = null;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private zanshinUntil = 0;
  private chudanSince = 0;

  motion(s: MotionSample): void {
    const prev = this.log[this.log.length - 1];
    this.log.push(s);
    while (this.log.length && s.t - this.log[0].t > 1500) this.log.shift();

    // 자세 · 잔심
    const ch = isChudan(s.h, s.e);
    if (ch && !this.chudan) this.chudanSince = s.t;
    this.chudan = ch;
    if (this.zanshinUntil && s.t <= this.zanshinUntil && ch && s.t - this.chudanSince >= 280 && s.t - this.lastAt > 250) {
      this.zanshinUntil = 0;
      this.onZanshin(s.t);
    } else if (this.zanshinUntil && s.t > this.zanshinUntil) this.zanshinUntil = 0;

    if (this.pendingT !== null) {
      // 봉우리 다음 패킷까지 왔으면 판정 (끝 각도까지 보려고)
      const t = this.pendingT;
      this.clearPending();
      this.fire(Math.max(t + 45, s.t));
      return;
    }
    if (!prev) return;
    const rate = rateOf(prev, s);
    // ① 회전: 빨라졌다가(휘두름) 느려지면(멈춤) 끝
    if (rate >= RATE_FAST) {
      if (!this.fast) this.fastFrom = prev;
      this.fast = true;
    } else if (this.fast && rate < RATE_STOP) {
      this.fast = false;
      const from = this.fastFrom ?? prev;
      // 위로 들어 올리고 멈춘 것(振りかぶり 꼭대기)은 휘두름이 아니다 → 내려칠 때까지 기다림
      const up = s.e - from.e;
      const raising = up > 8 && up > Math.abs(s.h - from.h);
      if (!raising && s.t - this.lastAt > COOLDOWN_MS) this.fire(s.t);
      return;
    }
    // ② 가속도 봉우리 (찌름처럼 각도가 안 바뀌는 동작)
    if (s.g >= ACCEL_TRIGGER_G && !this.fast && s.t - this.lastAt > COOLDOWN_MS) {
      this.pendingT = s.t;
      this.pending = setTimeout(() => {
        const t = this.pendingT;
        this.clearPending();
        if (t !== null) this.fire(t + 45);
      }, 120);
    }
  }

  /** 보드 타격 패킷 (휘두름이 멈춘 순간) */
  hit(t: number): void {
    this.clearPending();
    this.fast = false;
    this.fire(t + 45); // 타격 직후 패킷까지 포함
  }

  private clearPending(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.pendingT = null;
  }

  private fire(t: number): void {
    if (t - this.lastAt < COOLDOWN_MS) return;
    let win = this.log.filter((p) => p.t >= t - WINDOW_MS && p.t <= t + 1);
    // BLE가 패킷을 몰아서 주거나 화면이 버벅여 간격이 벌어지면 시간 창에 몇 개 안 남는다 → 직전 패킷 몇 개
    if (win.length < 5) win = this.log.filter((p) => p.t <= t + 1 && p.t >= t - 1200).slice(-10);
    const c = this.simple ? classifySimple(win) : classify(win);
    if (!c) return;
    this.lastAt = t;
    this.zanshinUntil = t + 1500;
    this.onSwing({ ...c, t });
  }

  reset(): void {
    this.log = [];
    this.lastAt = -Infinity;
    this.fast = false;
    this.zanshinUntil = 0;
  }
}
