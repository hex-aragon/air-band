// 연주가 끝나면 스틱 방향 오차를 고친다 (2026-11-29)
//
// [왜] 좌우 방향은 자이로를 더해서 얻으므로, 오래 치면 조금씩 한쪽으로 밀린다(중력 같은 기준이 없음).
//   밀리면 스네어를 노렸는데 하이햇 · 탐으로 읽힌다.
// [어떻게] 리듬 게임은 "이 순간 어느 드럼을 쳐야 했는지(노트)"를 안다. 스네어 노트에 맞춰 친 타격의
//   그 순간 스틱 좌우 각도를 모으면, 정면(0°)에서 얼마나 밀렸는지 알 수 있다. 사람마다 겨누는 자리가 조금씩
//   다르므로 평균 대신 가운데 값(중앙값)을 쓰고, 표본이 6개 이상 · 4° 이상 밀렸을 때만 고친다.
//   고치는 방법: 보드에 명령 < > 를 1°씩 보내 좌우 기준을 옮긴다 (펌웨어 StickOrientation::nudge).
//   한 곡에 최대 12°까지만 — 잘못 고쳐도 크게 틀어지지 않게.
import { CMD, type AirBandConnection, type MotionEvent } from './ble';

const SNARE = 0;
const MIN_SAMPLES = 6;
const MIN_FIX_DEG = 4;
const MAX_FIX_DEG = 12;
/** 타격 순간과 이 시간(ms) 안에 받은 방향만 쓴다 (모션 25Hz = 40ms 간격) */
const MOTION_FRESH_MS = 90;

interface Sample {
  h: number;
  at: number;
}

export interface AimFixResult {
  hand: number;
  /** 고친 각도. + = 스틱이 왼쪽으로 밀려 있어서 오른쪽으로 되돌림 */
  deg: number;
  samples: number;
}

export class AimFix {
  private last: (Sample | null)[] = [null, null];
  private errs: number[][] = [[], []];

  /** 새 곡을 시작할 때 */
  reset(): void {
    this.errs = [[], []];
  }

  motion(m: MotionEvent): void {
    const hand = m.hand ?? 0;
    if (hand > 1) return;
    this.last[hand] = { h: m.headingDeg, at: m.receivedAt };
  }

  /**
   * 센서 타격 하나 기록. wantLane = 그 순간 쳐야 했던 노트의 드럼 (맞혔든 다른 드럼으로 읽혔든).
   * 스네어 노트만 쓴다 (정면 = 0°로 목표가 분명함). maxDeg 넘게 벗어난 건 일부러 다른 곳을 친 것으로 보고 뺀다.
   */
  observe(hand: number, wantLane: number | undefined, receivedAt: number, maxDeg: number): void {
    if (wantLane !== SNARE || hand > 1) return;
    const m = this.last[hand];
    if (!m || receivedAt - m.at > MOTION_FRESH_MS) return;
    if (Math.abs(m.h) > maxDeg) return;
    this.errs[hand].push(m.h);
  }

  /** 곡이 끝나면: 밀린 만큼 보드에 고침 명령을 보내고 결과를 돌려준다 */
  apply(conn: AirBandConnection): AimFixResult[] {
    const out: AimFixResult[] = [];
    for (const hand of [0, 1]) {
      const e = this.errs[hand];
      if (e.length < MIN_SAMPLES) continue;
      const med = median(e);
      if (Math.abs(med) < MIN_FIX_DEG) continue;
      const deg = Math.max(-MAX_FIX_DEG, Math.min(MAX_FIX_DEG, Math.round(med)));
      // med > 0: 정면을 겨눴는데 왼쪽(+)으로 읽힘 → 읽는 값을 오른쪽으로 deg만큼 (명령 > 하나 = -1°)
      const cmd = deg > 0 ? CMD.nudgeRight : CMD.nudgeLeft;
      void conn.sendTo(hand, cmd.repeat(Math.abs(deg)));
      out.push({ hand, deg, samples: e.length });
    }
    this.reset();
    return out;
  }
}

export function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
