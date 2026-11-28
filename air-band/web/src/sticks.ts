// 스틱 여러 개(최대 2개: 오른손 · 왼손) 연결 관리
//
// [한눈에 보기]
//   ┌ 칸 R (오른손) ─ AirBandConnection ─┐
//   │                                     ├─▶ StickHub.onHit / onMotion / onAxis (hand 채워서)
//   └ 칸 L (왼손)   ─ AirBandConnection ─┘
//
//   페이지는 AirBandConnection 대신 StickHub를 쓰면 된다. 모양(onHit · onState · connect · send …)이 같다.
//   - connect()      : 빈 칸에 보드 하나 더 연결 (기기 고르기 창은 클릭마다 하나 — 브라우저 보안 규칙)
//   - disconnect()   : 전부 끊기.  disconnectHand(h) : 그 손만
//   - send(cmd, h?)  : h가 없으면 연결된 스틱 모두에게. 축 맞추기(a)는 꼭 한 손만 (세운 스틱만 재야 하므로)
//
// [설명] 손은 어떻게 정하나
//   1) 보드 이름: AirBand-L = 왼손, AirBand-R = 오른손 (펌웨어 명령 L / R로 저장한 값)
//   2) 보드가 정보 패킷(PKT_INFO)으로 알려 주면 그 값
//   3) 그 손 칸이 이미 차 있으면(둘 다 AirBand-R인 옛 상태) 빈 손으로 임시 배정하고 mismatch = true
//      → 위 메뉴가 "이 스틱을 왼손으로 저장"을 보여 준다 (보드에 L 전송 → 다시 켜지고 자동 재연결)
//
// [설명] 보드 시계는 보드마다 다르다
//   타격 시각 boardMs는 각 보드의 millis()라서 두 보드를 그대로 섞으면 안 된다. 칸마다
//   "받은 시각 - 보드 시각"의 최솟값(= 가장 덜 밀린 패킷 기준)을 따로 기억해서, boardMs를
//   페이지 시계(performance.now) 기준으로 바꿔 넘긴다. 페이지가 하던 최소 지연 보정은 그대로 둬도 된다(≈0이 됨).
//   보드가 다시 켜지면 millis가 0부터 다시 시작하므로 (재)연결 때마다 새로 잰다.
import {
  AirBandConnection,
  CMD,
  DEVICE_NAME,
  DEVICE_NAME_LEFT,
  type AxisResult,
  type BatteryInfo,
  type ConnState,
  type HitEvent,
  type MotionEvent,
} from './ble';

export type Hand = 0 | 1;
export const HAND_R: Hand = 0;
export const HAND_L: Hand = 1;
export const HAND_NAME: Record<Hand, string> = { 0: '오른손', 1: '왼손' };
/** 손별 색 (화면 · 궤적) */
export const HAND_HUE: Record<Hand, number> = { 0: 28, 1: 195 };

export interface StickInfo {
  hand: Hand;
  state: ConnState;
  /** 'AirBand-R' · '📱 폰 센서' 등 */
  name: string;
  phone: boolean;
  /** 보드에 저장된 손 (모르면 null) */
  savedHand: Hand | null;
  /** 저장된 손과 지금 배정이 다름 → "이 손으로 저장" 권하기 */
  mismatch: boolean;
}

interface Slot {
  hand: Hand;
  conn: AirBandConnection;
  state: ConnState;
  name: string;
  savedHand: Hand | null;
  /** 받은 시각 - 보드 시각 의 최솟값 (ms) */
  clockOffset: number;
}

/** 새로 붙은 스틱에도 다시 보내 줄 "설정" 명령 (모션 켜기 · 모드 · 드럼 간격) */
const STICKY: Record<string, string> = {
  [CMD.motionOn]: 'motion',
  [CMD.motionOff]: 'motion',
  [CMD.conduct]: 'mode',
  [CMD.drum]: 'mode',
  '1': 'zone',
  '2': 'zone',
  '3': 'zone',
};

export class StickHub {
  onHit: (e: HitEvent) => void = () => {};
  onMotion: (m: MotionEvent) => void = () => {};
  onAxis: (r: AxisResult) => void = () => {};
  /** 전체 상태: 하나라도 연결돼 있으면 connected */
  onState: (s: ConnState, detail?: string) => void = () => {};
  onBattery: (b: BatteryInfo) => void = () => {};
  /** 칸별 상태가 바뀔 때 (위 메뉴용) */
  onSticks: (list: StickInfo[]) => void = () => {};
  /** 한 칸에만 해당하는 알림 (다른 스틱은 계속 연결된 상태에서 끊김 등) */
  onNotice: (msg: string) => void = () => {};

  private slots: Slot[] = [];
  private sticky = new Map<string, string>();
  private lastState: ConnState = 'disconnected';
  private lastDetail = '';

  /** 연결된(또는 연결 중인) 스틱 정보, 오른손 먼저 */
  get sticks(): StickInfo[] {
    return [...this.slots]
      .sort((a, b) => a.hand - b.hand)
      .map((s) => ({
        hand: s.hand,
        state: s.state,
        name: s.name,
        phone: s.conn.isPhone,
        savedHand: s.savedHand,
        mismatch: s.savedHand !== null && s.savedHand !== s.hand && s.state === 'connected',
      }));
  }

  get connectedCount(): number {
    return this.slots.filter((s) => s.state === 'connected').length;
  }

  /** 칸이 남았는지 (스틱 2개까지) */
  get hasFreeSlot(): boolean {
    return this.slots.length < 2;
  }

  /** 하나라도 폰 센서면 true (페이지의 "📱 폰으로 치기" 토글용) */
  get isPhone(): boolean {
    return this.slots.some((s) => s.conn.isPhone);
  }

  /** 한 손만 쓰는 화면(지휘 · TinyML)이 따를 손: 오른손이 있으면 오른손 */
  get primaryHand(): Hand {
    const r = this.slots.find((s) => s.hand === HAND_R && s.state === 'connected');
    if (r) return HAND_R;
    const any = this.slots.find((s) => s.state === 'connected');
    return any ? any.hand : HAND_R;
  }

  isConnected(hand: Hand): boolean {
    return this.slots.some((s) => s.hand === hand && s.state === 'connected');
  }

  /** 보드 하나 연결 (빈 칸으로). 버튼 클릭 안에서 부를 것. want = 바라는 손 (비어 있으면) */
  async connect(want?: Hand): Promise<void> {
    const slot = this.newSlot(want);
    if (!slot) {
      this.onNotice('스틱은 2개까지 연결할 수 있어요');
      return;
    }
    // 같은 보드를 또 고르면 연결하지 않는다 (기존 연결은 그대로)
    slot.conn.rejectDevice = (d) =>
      this.slots.some((s) => s !== slot && s.conn.deviceId === d.id) ? '이미 연결된 스틱이에요 — 다른 보드를 고르세요' : null;
    try {
      await slot.conn.connect();
    } catch (err) {
      this.dropSlot(slot);
      throw err;
    }
  }

  /** 폰 센서를 빈 칸에 (iOS 권한 때문에 클릭 안에서 다른 await보다 먼저 부를 것) */
  async connectPhone(want?: Hand): Promise<void> {
    if (this.isPhone) return;
    const slot = this.newSlot(want);
    if (!slot) {
      this.onNotice('스틱은 2개까지 연결할 수 있어요');
      return;
    }
    slot.name = '📱 폰 센서';
    try {
      await slot.conn.connectPhone();
    } catch (err) {
      this.dropSlot(slot);
      throw err;
    }
  }

  disconnect(): void {
    for (const s of [...this.slots]) s.conn.disconnect();
  }

  disconnectHand(hand: Hand): void {
    this.slots.find((s) => s.hand === hand)?.conn.disconnect();
  }

  /** 명령 보내기. hand가 없으면 연결된 스틱 모두 */
  send(cmd: string, hand?: Hand): Promise<void> {
    const key = STICKY[cmd];
    if (key && hand === undefined) this.sticky.set(key, cmd);
    const targets = this.slots.filter((s) => s.state === 'connected' && (hand === undefined || s.hand === hand));
    return Promise.all(targets.map((s) => s.conn.send(cmd))).then(() => undefined);
  }

  /** 두 스틱의 손을 맞바꾼다 (화면에서만. 보드에 저장하려면 saveHand) */
  swapHands(): void {
    if (this.slots.length !== 2) return;
    for (const s of this.slots) s.hand = (1 - s.hand) as Hand;
    this.emit();
  }

  /** 지금 배정된 손을 그 보드에 저장 (보드가 다시 켜지고 자동 재연결된다). 폰은 저장할 곳이 없음 */
  saveHand(hand: Hand): void {
    const s = this.slots.find((x) => x.hand === hand);
    if (!s || s.conn.isPhone) return;
    void s.conn.send(hand === HAND_L ? CMD.handLeft : CMD.handRight);
    this.onNotice(`${HAND_NAME[hand]} 스틱으로 저장 — 보드가 다시 켜진 뒤 자동으로 다시 붙어요`);
  }

  // -------------------------------------------------------------------------
  private newSlot(want?: Hand): Slot | null {
    if (!this.hasFreeSlot) return null;
    const used = new Set(this.slots.map((s) => s.hand));
    const hand: Hand = want !== undefined && !used.has(want) ? want : !used.has(HAND_R) ? HAND_R : HAND_L;
    const slot: Slot = { hand, conn: new AirBandConnection(), state: 'disconnected', name: '', savedHand: null, clockOffset: Infinity };
    const c = slot.conn;
    c.onHit = (e) => {
      if (!this.slots.includes(slot)) return;
      if (!c.isPhone && e.hand <= 1 && slot.savedHand === null) this.settleHand(slot, e.hand as Hand);
      slot.clockOffset = Math.min(slot.clockOffset, e.receivedAt - e.boardMs);
      this.onHit({ ...e, hand: slot.hand, boardMs: e.boardMs + slot.clockOffset });
    };
    c.onMotion = (m) => {
      if (this.slots.includes(slot)) this.onMotion({ ...m, hand: slot.hand });
    };
    c.onAxis = (r) => {
      if (this.slots.includes(slot)) this.onAxis({ ...r, hand: slot.hand });
    };
    c.onBattery = (b) => this.onBattery(b);
    c.onInfo = (i) => {
      if (!this.slots.includes(slot) || i.hand > 1) return;
      // 브라우저는 보드의 옛 이름을 기억하기도 한다 → 보드가 알려 준 손으로 이름 표시
      if (/^AirBand-[LR]$/.test(slot.name)) slot.name = i.hand === HAND_L ? DEVICE_NAME_LEFT : DEVICE_NAME;
      this.settleHand(slot, i.hand as Hand);
    };
    c.onState = (st, detail) => this.slotState(slot, st, detail);
    this.slots.push(slot);
    return slot;
  }

  private slotState(slot: Slot, st: ConnState, detail?: string): void {
    if (!this.slots.includes(slot)) return;
    slot.state = st;
    if (st === 'connected') {
      slot.clockOffset = Infinity; // 보드가 다시 켜졌을 수 있음 → 시계 새로 재기
      if (!slot.conn.isPhone) {
        slot.name = slot.conn.deviceName ?? detail ?? '보드';
        this.settleHand(slot, slot.name === DEVICE_NAME_LEFT ? HAND_L : /AirBand-R/.test(slot.name) ? HAND_R : null, false);
        void slot.conn.send(CMD.info);
      }
      for (const cmd of this.sticky.values()) void slot.conn.send(cmd);
    }
    if (st === 'disconnected') {
      this.dropSlot(slot, false);
      // 다른 스틱이 아직 있으면 전체 상태는 그대로라 페이지가 모름 → 따로 알림
      if (detail && this.slots.length) this.onNotice(`${HAND_NAME[slot.hand]}: ${detail}`);
      this.emit(detail);
      return;
    }
    this.emit(st === 'connecting' ? detail : undefined);
  }

  /** 보드가 알려 준 손으로 칸 옮기기 (그 손이 비어 있을 때만) */
  private settleHand(slot: Slot, saved: Hand | null, emit = true): void {
    if (saved === null) return;
    slot.savedHand = saved;
    if (slot.hand !== saved && !this.slots.some((s) => s !== slot && s.hand === saved)) slot.hand = saved;
    if (emit) this.emit();
  }

  private dropSlot(slot: Slot, emit = true): void {
    this.slots = this.slots.filter((s) => s !== slot);
    if (emit) this.emit();
  }

  /** 전체 상태를 계산해서 바뀌었을 때만 페이지에 알린다 */
  private emit(detail?: string): void {
    this.onSticks(this.sticks);
    const connected = this.slots.filter((s) => s.state === 'connected');
    let st: ConnState;
    let d: string;
    if (connected.length) {
      st = 'connected';
      d = this.sticks
        .filter((s) => s.state === 'connected')
        .map((s) => (this.slots.length > 1 ? `${HAND_NAME[s.hand]} ${s.name}` : s.name))
        .join(' · ');
    } else if (this.slots.some((s) => s.state === 'connecting')) {
      st = 'connecting';
      d = detail ?? '';
    } else {
      st = 'disconnected';
      d = detail ?? '';
    }
    if (st === this.lastState && d === this.lastDetail && st !== 'disconnected') return;
    if (st === 'disconnected' && this.lastState === 'disconnected' && !d) return;
    this.lastState = st;
    this.lastDetail = d;
    this.onState(st, d || undefined);
  }
}
