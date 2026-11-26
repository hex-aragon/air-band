// 검도 기술 알아보기: 스틱(죽도) 방향 기록 → 머리 · 손목 · 허리 · 찌르기
//
// [한눈에 보기]
//   보드 모션 패킷(25Hz: 좌우 h · 위아래 e · 40ms 최대 가속도 g) ─┐
//   보드 타격 패킷(휘두름 끝 = 가속도 봉우리) ────────────────────┼─▶ SwingDetector ─▶ onSwing(기술, 세기)
//   (타격 패킷이 안 와도 가속도가 크게 튀면 휘두름으로 본다)      ┘
//
// [설명] 기술 구별 = 휘두르기 직전 0.35초 동안 스틱 끝이 움직인 방향
//   머리(面)  : 위에서 아래로 곧게 크게 (위아래 변화가 크고 좌우는 작다)
//   손목(小手): 아래로 내려치는데 비스듬히(좌우도 같이) 또는 짧게
//   허리(胴)  : 옆으로 크게 (좌우 변화가 위아래보다 크다)
//   찌르기(突き): 각도는 거의 안 바뀌는데 앞으로 세게 (가속도만 크다)
//   각도 기준은 "정면 맞추기" 방향. h + = 왼쪽, e + = 위.

export type Tech = 'men' | 'kote' | 'do' | 'tsuki';

export const TECH_INFO: Record<Tech, { name: string; hanja: string; how: string; key: string; color: string; arrow: string }> = {
  men: { name: '머리', hanja: '面', how: '위에서 아래로 곧게 크게', key: '↑ 또는 W', color: '#ef4444', arrow: '⬇' },
  kote: { name: '손목', hanja: '小手', how: '비스듬히 아래로 짧게', key: '↓ 또는 S', color: '#f59e0b', arrow: '↘' },
  do: { name: '허리', hanja: '胴', how: '옆으로 크게 베기', key: '← → 또는 A D', color: '#3b82f6', arrow: '⬌' },
  tsuki: { name: '찌르기', hanja: '突き', how: '앞으로 쭉 찌르기', key: '스페이스', color: '#a855f7', arrow: '●' },
};

export interface MotionSample {
  t: number; // performance.now() ms
  h: number;
  e: number;
  g: number; // 가속도 크기 (g)
}

export interface Swing {
  tech: Tech;
  /** 0~1 세기 */
  power: number;
  t: number;
  /** 판단 근거 (화면 표시 · 시험용) */
  dh: number;
  de: number;
}

/** 휘두르기 직전 몇 ms를 볼지 */
const WINDOW_MS = 380;
/** 한 번 휘두르면 이 시간 동안은 다시 안 잡는다 (되돌아오는 동작 무시) */
const COOLDOWN_MS = 320;
/** 타격 패킷 없이 가속도로만 잡을 때의 기준 (g) */
const ACCEL_TRIGGER_G = 2.1;

/**
 * 창 안의 방향 기록 → 기술. 순수 함수 (시험용으로 따로 꺼냄).
 * @returns 기술을 알 수 없으면 null (거의 안 움직임)
 */
export function classify(win: MotionSample[]): Omit<Swing, 't'> | null {
  if (win.length < 2) return null;
  // 시작점 = 창 앞쪽에서 가장 높이 든 곳(머리 · 손목은 들었다가 내려치므로), 끝점 = 마지막
  const head = win.slice(0, Math.max(1, Math.ceil(win.length * 0.7)));
  let start = head[0];
  for (const p of head) if (p.e > start.e) start = p;
  const end = win[win.length - 1];
  // 옆으로 베기는 들어 올리지 않으므로, 좌우 변화는 창 전체의 최대 폭으로 본다
  const hs = win.map((p) => p.h);
  const hSpan = Math.max(...hs) - Math.min(...hs);
  const de = end.e - start.e;
  const dhEnd = end.h - win[0].h;
  const dh = Math.abs(dhEnd) >= hSpan * 0.6 ? dhEnd : Math.sign(dhEnd || 1) * hSpan;
  const maxG = Math.max(...win.map((p) => p.g));
  const rot = Math.hypot(dh, de);
  const power = Math.max(0.15, Math.min(1, (maxG - 1) / 2.5 + rot / 150));

  if (rot < 14) return maxG >= 1.6 ? { tech: 'tsuki', power, dh, de } : null;
  if (Math.abs(dh) > Math.abs(de) * 1.15 && Math.abs(dh) >= 18) return { tech: 'do', power, dh, de };
  if (de <= -10) {
    // 아래로 내려침: 곧고 크면 머리, 비스듬하거나 짧으면 손목
    const slant = Math.abs(dh) / Math.max(1, -de);
    return slant >= 0.45 || de > -28 ? { tech: 'kote', power, dh, de } : { tech: 'men', power, dh, de };
  }
  // 위로 올려 치기 등 애매한 동작: 가장 가까운 것
  return Math.abs(dh) >= Math.abs(de) ? { tech: 'do', power, dh, de } : { tech: 'men', power, dh, de };
}

export class SwingDetector {
  onSwing: (s: Swing) => void = () => {};
  private log: MotionSample[] = [];
  private lastAt = -Infinity;
  /** 가속도로 잡은 뒤, 조금 더 기다렸다가(끝 각도까지 보려고) 판정 */
  private pending: ReturnType<typeof setTimeout> | null = null;
  private pendingT: number | null = null;

  motion(s: MotionSample): void {
    this.log.push(s);
    while (this.log.length && s.t - this.log[0].t > 1200) this.log.shift();
    if (this.pendingT !== null) {
      // 봉우리 다음 패킷까지 왔으면 판정 (끝 각도까지 보려고)
      const t = this.pendingT;
      this.clearPending();
      this.fire(Math.max(t + 45, s.t));
      return;
    }
    if (s.g >= ACCEL_TRIGGER_G && s.t - this.lastAt > COOLDOWN_MS) {
      this.pendingT = s.t;
      // 다음 패킷이 안 오면 0.1초 뒤에 있는 것만으로
      this.pending = setTimeout(() => {
        const t = this.pendingT;
        this.clearPending();
        if (t !== null) this.fire(t + 45);
      }, 100);
    }
  }

  /** 보드 타격 패킷 (휘두름이 멈춘 순간) */
  hit(t: number): void {
    this.clearPending();
    this.fire(t + 45); // 타격 직후 패킷까지 포함
  }

  private clearPending(): void {
    if (this.pending) clearTimeout(this.pending);
    this.pending = null;
    this.pendingT = null;
  }

  private fire(t: number): void {
    if (t - this.lastAt < COOLDOWN_MS) return;
    let win = this.log.filter((p) => p.t >= t - WINDOW_MS && p.t <= t);
    // BLE가 패킷을 몰아서 주거나 화면이 버벅여 간격이 벌어지면 시간 창에 몇 개 안 남는다 → 직전 패킷 몇 개(최대 1초 전까지)
    if (win.length < 5) win = this.log.filter((p) => p.t <= t && p.t >= t - 1000).slice(-7);
    const c = classify(win);
    if (!c) return;
    this.lastAt = t;
    this.onSwing({ ...c, t });
  }

  reset(): void {
    this.log = [];
    this.lastAt = -Infinity;
  }
}
