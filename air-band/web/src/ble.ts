// BLE 연결 · 패킷 파싱 (Nordic UART Service)

// [한눈에 보기] 이 파일이 하는 일
//   1) 브라우저의 Web Bluetooth API로 보드(AirBand-R)를 찾아 연결한다.
//   2) 보드의 TX 특성(characteristic)에 notify를 구독한다 → 보드가 보낼 때마다 이벤트가 온다.
//   3) 받은 바이트를 8바이트씩 잘라 HitEvent(타격) / MotionEvent(스틱 방향)로 바꿔 콜백으로 넘긴다.
//   4) send()로 보드에 한 글자 명령을 보낸다 (RX 특성). c 정면 맞추기 · m 모션 켜기 · x 끄기
//   소리·화면은 이 파일이 모른다. main.ts가 onHit을 받아 처리한다.
//
// [설명] UUID는 BLE 서비스/특성의 고유 이름표다. 아래 세 개는 Nordic UART Service 표준값이라
//   펌웨어의 BLEUart와 자동으로 맞는다. TX/RX는 "보드 입장"에서 붙인 이름이다.
import { PhoneStick } from './phone';

export const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // 보드 → 브라우저 (notify)
export const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // 브라우저 → 보드 (write, 한 글자 명령)
export const DEVICE_NAME = 'AirBand-R';
/** 명령 L로 왼손을 저장한 보드의 이름 (펌웨어 BLE_NAME_LEFT) */
export const DEVICE_NAME_LEFT = 'AirBand-L';

export const PACKET_SIZE = 8;
/** 0번 바이트가 이 값이면 모션 패킷 (타격 패킷의 0번 바이트 hand는 0/1) — 펌웨어 PKT_MOTION과 같음 */
export const PKT_MOTION = 0x80;
/** 축 맞추기 결과 패킷 — 펌웨어 PKT_AXIS. [1] 1=성공 [2..7] 축 x,y,z ×10000 (int16) */
export const PKT_AXIS = 0x81;
/** 기기 정보 패킷 — 펌웨어 PKT_INFO (명령 i · L · R의 답). [1] hand 0/1 [2] 형식 버전 [3] mode */
export const PKT_INFO = 0x82;
/** 휘둘러서 축 찾기 진행 — 펌웨어 PKT_LEARN (명령 w). [1] 모은 타격 [2] 필요한 수 [3] 0 진행 · 1 성공 · 2 실패 [4] 실패 이유 */
export const PKT_LEARN = 0x83;

/** 휘둘러서 축 찾기 진행 */
export interface LearnProgress {
  hand: number;
  hits: number;
  need: number;
  state: 'run' | 'ok' | 'fail';
  /** 실패 이유: 1 시간 초과 · 타격 부족, 2 회전 방향이 또렷하지 않음, 3 내려치는 방향이 들쭉날쭉, 4 스틱이 수직에 가까움 */
  why: number;
}

/** 보드에 보내는 한 글자 명령 (펌웨어 handleCommand와 같음) */
export const CMD = { recenter: 'c', axis: 'a', motionOn: 'm', motionOff: 'x', conduct: 'k', drum: 'd', learnAxis: 'w', saveLeft: 'L', saveRight: 'R', info: 'i', nudgeLeft: '<', nudgeRight: '>', nudgeUp: '^', nudgeDown: '_' } as const;

/** 축 맞추기 결과 */
export interface AxisResult {
  ok: boolean;
  axis: [number, number, number];
  /** 어느 스틱의 결과인지 (0 오른손 · 1 왼손). 폰이면 없음 */
  hand?: number;
}

/** 타격 이벤트 (패킷 8바이트 + 수신 시각) */
export interface HitEvent {
  hand: number; // 0 = 오른손, 1 = 왼손 (스틱 두 개면 연결 순서로 정함 — AirBandConnection 참고)
  mode: number; // 0 = 드럼
  cls: number; // 0 스네어 · 1 킥 · 2 하이햇 · 3 탐 · 4 크래시
  velocity: number; // 0~127
  /** 보드 millis를 페이지 시계 쪽으로 옮긴 값 (보드마다 따로 맞춤). 판정은 이 값 + 페이지의 minOffset(≈0) */
  boardMs: number;
  receivedAt: number; // 브라우저 수신 시각 (performance.now)
}

/** 스틱 방향 (모션 스트림, 25Hz). 각도는 "정면 맞추기" 한 방향 기준 */
export interface MotionEvent {
  zone: number; // 지금 치면 나올 드럼 클래스
  headingDeg: number; // + = 왼쪽, - = 오른쪽
  elevationDeg: number; // + = 위
  accelG: number; // 가속도 크기 (가만히 있으면 약 1g)
  receivedAt: number;
  /** 어느 스틱인지 (0 오른손 · 1 왼손). 파싱 직후엔 없고 연결 객체가 채운다 */
  hand?: number;
}

export type ConnState = 'disconnected' | 'connecting' | 'connected';

/** 배터리: 숫자(%) 또는 'none'(배터리 서비스 없음 — USB 전원) */
export type BatteryInfo = number | 'none';

/**
 * notify 값을 이벤트 배열로 변환. 한 번에 여러 패킷이 붙어서 올 수도 있으므로 8바이트 단위로 자른다.
 * 8의 배수가 아닌 나머지 바이트는 버린다.
 */
// [설명] DataView = 바이트 배열에서 "몇 번째 바이트부터 몇 바이트를 어떤 형식으로" 읽게 해 주는 도구.
//   getUint8(n)          : n번째 1바이트를 0~255 정수로
//   getUint32(n, true)   : n번째부터 4바이트를 little-endian 정수로 (펌웨어 buildPacket()과 같은 순서)
export function parsePackets(dv: DataView, receivedAt: number): HitEvent[] {
  const out: HitEvent[] = [];
  for (let off = 0; off + PACKET_SIZE <= dv.byteLength; off += PACKET_SIZE) {
    if (dv.getUint8(off) >= PKT_MOTION) continue; // 0x80 이상은 타격이 아님 (모션 · 축 결과)
    out.push({
      hand: dv.getUint8(off + 0),
      mode: dv.getUint8(off + 1),
      cls: dv.getUint8(off + 2),
      velocity: Math.min(127, dv.getUint8(off + 3)),
      boardMs: dv.getUint32(off + 4, true), // little-endian
      receivedAt,
    });
  }
  return out;
}

/** notify 값에서 모션 패킷만 골라낸다. [1] zone, [2..3] heading×10, [4..5] elevation×10 (int16), [6..7] mg (uint16) */
export function parseMotions(dv: DataView, receivedAt: number): MotionEvent[] {
  const out: MotionEvent[] = [];
  for (let off = 0; off + PACKET_SIZE <= dv.byteLength; off += PACKET_SIZE) {
    if (dv.getUint8(off) !== PKT_MOTION) continue;
    out.push({
      zone: dv.getUint8(off + 1),
      headingDeg: dv.getInt16(off + 2, true) / 10,
      elevationDeg: dv.getInt16(off + 4, true) / 10,
      accelG: dv.getUint16(off + 6, true) / 1000,
      receivedAt,
    });
  }
  return out;
}

/** Web Bluetooth 사용 가능 여부 */
// [설명] Web Bluetooth는 보안상 HTTPS 또는 localhost 페이지에서만 쓸 수 있다(isSecureContext).
//   또 Chrome/Edge 계열만 지원하고 iOS·Firefox는 navigator.bluetooth 자체가 없다.
export function webBluetoothSupport(): { ok: boolean; reason?: string } {
  if (!window.isSecureContext) {
    return { ok: false, reason: 'Web Bluetooth는 HTTPS 또는 localhost에서만 동작합니다. 주소를 확인하세요.' };
  }
  const ua = navigator.userAgent;
  if (!('bluetooth' in navigator)) {
    const ios = /iPad|iPhone|iPod/.test(ua);
    return {
      ok: false,
      reason: ios
        ? 'iOS Safari/Chrome은 Web Bluetooth를 지원하지 않아 보드는 연결할 수 없습니다. 📱 폰으로 치기는 됩니다. (보드는 Android Chrome · PC Chrome/Edge 또는 Bluefy 앱 브라우저)'
        : '이 브라우저는 Web Bluetooth를 지원하지 않습니다. Chrome 또는 Edge를 사용하세요. (폰이면 📱 폰으로 치기는 됩니다)',
    };
  }
  return { ok: true };
}

/** 스틱 두 개까지: 0 = 오른손, 1 = 왼손 */
export const MAX_STICKS = 2;
export const HAND_NAME = ['오른손', '왼손'] as const;

/** 연결된 보드 하나 (스틱 하나) */
interface Board {
  device: BluetoothDevice;
  hand: number;
  tx: BluetoothRemoteGATTCharacteristic | null;
  rx: BluetoothRemoteGATTCharacteristic | null;
  /** 사용자가 끊은 게 아니면 true → 연결이 끊기면 자동으로 다시 붙는다 */
  want: boolean;
  ready: boolean;
  /** GATT 쓰기는 한 번에 하나만 가능해서 줄 세워 보낸다 (보드마다) */
  writeChain: Promise<void>;
  /** (수신 시각 - 보드 시각)의 최솟값 = 이 보드 시계 → 페이지 시계 변환값 */
  minOffset: number;
  /** 보드가 정보 패킷으로 알려 준 저장된 손 (옛 펌웨어면 undefined) */
  boardHand?: number;
  /** 보드에 축 맞추기 값이 저장돼 있는지 (정보 패킷 [4], 2026-11-29 펌웨어부터) */
  axisSaved?: boolean;
  onNotify: (ev: Event) => void;
  onDisconnect: () => void;
}

/** 화면에 보여 줄 스틱 정보 */
export interface StickInfo {
  hand: number;
  name: string;
  ready: boolean;
  /** 보드에 저장된 손 (명령 L / R). 옛 펌웨어라 모르면 undefined. hand와 다르면 "보드에 저장"을 권한다 */
  boardHand?: number;
  /** 보드에 축 맞추기 값이 저장돼 있으면 true → 맞추기 안내가 축 단계를 건너뛴다 */
  axisSaved?: boolean;
}

// [설명] 스틱 두 개 (2026-11)
//   보드마다 따로 BLE 연결을 하나씩 만든다(Board). 두 보드는 펌웨어가 같아서 패킷의 hand 바이트가 둘 다 0이므로,
//   (옛 펌웨어 기준) "몇 번째로 연결했나"로 손을 정한다: 처음 = 오른손, 두 번째 = 왼손. 바꾸기(swapHands)도 된다.
//   한 번 정한 손은 기기 id로 브라우저에 저장해서, 다음에 다시 연결해도 같은 손이 된다.
//   두 보드의 millis()는 서로 다른 시계라 그대로 섞으면 판정이 틀어진다. 그래서 보드마다
//   "가장 빨리 도착한 패킷의 (수신 시각 - 보드 시각)"을 기억해 boardMs를 페이지 시계(performance.now) 쪽으로 옮겨서 넘긴다.
//   (페이지가 하던 minOffset 계산은 그대로 둬도 0 근처가 되어 결과가 같다)
const HAND_KEY = 'airband.hands';
function loadHands(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(HAND_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function saveHand(id: string, hand: number): void {
  try {
    const m = loadHands();
    m[id] = hand;
    localStorage.setItem(HAND_KEY, JSON.stringify(m));
  } catch {
    // 저장 불가 — 이번만
  }
}

// [설명] 새로고침 · 다른 화면으로 가도 연결 유지 (2026-11-29)
//   웹 페이지를 다시 열면 블루투스 연결은 브라우저가 무조건 끊는다. 그래서 "연결해 둔 스틱 id"를 기억해 두고,
//   다음 페이지가 열리면 navigator.bluetooth.getDevices()(이 사이트에 허락한 기기 목록)에서 찾아 선택 창 없이 다시 붙는다.
//   보드가 바로 안 붙으면 광고를 기다렸다가(watchAdvertisements) 붙는다. 사용자가 [끊기]를 누른 스틱만 잊는다.
//   getDevices가 없는 브라우저(크롬 설정에 따라)는 자동으로 못 붙음 → restore()가 'unsupported'를 돌려준다.
const KEEP_KEY = 'airband.keepSticks';
function loadKeep(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEEP_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function setKeep(id: string, on: boolean): void {
  try {
    const ids = loadKeep().filter((x) => x !== id);
    if (on) ids.push(id);
    localStorage.setItem(KEEP_KEY, JSON.stringify(ids.slice(-MAX_STICKS)));
  } catch {
    // 저장 불가 — 이번만
  }
}

/** restore() 결과: 다시 붙인 스틱 수, 또는 기억한 스틱이 없음 / 브라우저가 못 함 */
//   noWatch: 브라우저에 watchAdvertisements가 없음 (크롬 "Experimental Web Platform features" 설정이 꺼져 있음).
//            이러면 새로고침 직후 보드를 아직 "못 본" 상태라 gatt.connect()가 실패하기 쉽다 (특히 Windows)
export type RestoreResult = { restored: number; remembered: number; unsupported: boolean; noWatch?: boolean };

export class AirBandConnection {
  onHit: (e: HitEvent) => void = () => {};
  onMotion: (m: MotionEvent) => void = () => {};
  onAxis: (r: AxisResult) => void = () => {};
  /** 휘둘러서 축 찾기 진행 (명령 w) */
  onLearn: (p: LearnProgress) => void = () => {};
  /** 전체 상태: 스틱이 하나라도 연결돼 있으면 'connected'. 스틱 수가 바뀔 때마다 다시 불린다 */
  onState: (s: ConnState, detail?: string) => void = () => {};
  onBattery: (b: BatteryInfo) => void = () => {};

  private boards: Board[] = [];
  /** 폰 단독 모드일 때만 있음 (보드 대신 폰 센서) */
  private phone: PhoneStick | null = null;

  /** 연결된 스틱 목록 (손 순서) */
  get sticks(): StickInfo[] {
    return this.boards
      // 두 보드 이름이 같아서(AirBand-R) 기기 id 끝 4글자를 붙여 구별한다
      .map((b) => ({ hand: b.hand, name: `${b.device.name ?? DEVICE_NAME} · #${b.device.id.replace(/[^A-Za-z0-9]/g, '').slice(-4)}`, ready: b.ready, boardHand: b.boardHand, axisSaved: b.axisSaved }))
      .sort((a, b) => a.hand - b.hand);
  }
  /** 실제로 데이터를 받는 스틱 수 (폰이면 1) */
  get stickCount(): number {
    return this.phone ? 1 : this.boards.filter((b) => b.ready).length;
  }

  // [설명] 연결 절차 (await = 그 단계가 끝날 때까지 기다림)
  //   requestDevice()      : 브라우저가 기기 선택 창을 띄운다. 반드시 사용자 클릭 안에서 불러야 한다(보안 규칙).
  //                          filters에 맞는 기기(이름 AirBand-R 또는 NUS 서비스)만 목록에 나온다.
  //   gatt.connect()       : 실제 무선 연결
  //   getPrimaryService()  : 보드 안의 NUS 서비스 찾기
  //   getCharacteristic()  : 그 안의 TX 특성 찾기
  //   startNotifications() : "값 생기면 알려줘" 구독 → 보드의 bleuart.notifyEnabled()가 true가 된다
  /** 스틱 연결. 이미 하나 있으면 두 번째 스틱(왼손)으로 추가한다 */
  async connect(): Promise<void> {
    if (this.phone) this.stopPhone();
    if (this.boards.length >= MAX_STICKS) throw new Error(`스틱은 ${MAX_STICKS}개까지 연결할 수 있습니다`);
    this.emitState('connecting', this.boards.length ? '두 번째 스틱 고르는 중' : undefined);
    let board: Board | null = null;
    try {
      const device = await navigator.bluetooth.requestDevice({
        // 이름은 스캔 응답에 들어 있음. 이름 또는 NUS 서비스 UUID 중 하나로 찾는다.
        filters: [{ name: DEVICE_NAME }, { name: DEVICE_NAME_LEFT }, { services: [NUS_SERVICE] }],
        optionalServices: [NUS_SERVICE, 'battery_service'],
      });
      if (this.boards.some((b) => b.device.id === device.id)) {
        throw new Error('이미 연결된 스틱이에요 — 목록에서 다른 AirBand를 고르세요 (두 번째 보드의 전원을 켜 두세요)');
      }
      const used = new Set(this.boards.map((b) => b.hand));
      const saved = loadHands()[device.id];
      // 보드 이름이 AirBand-L이면 (명령 L로 저장한 보드) 왼손이 먼저. 그다음 이 브라우저에 기억한 손, 그다음 빈 손
      const named = device.name === DEVICE_NAME_LEFT ? 1 : undefined;
      const hand = [named, saved].find((h) => h !== undefined && !used.has(h)) ?? [0, 1].find((h) => !used.has(h))!;
      board = this.makeBoard(device, hand);
      this.boards.push(board);
      saveHand(device.id, hand);
      setKeep(device.id, true);
      // 첫 연결이 "GATT 실패"로 가끔 튕긴다(특히 Windows) → 몇 번 다시 시도
      await this.withRetry(board, () => this.attach(board!), 3);
    } catch (err) {
      if (board) this.removeBoard(board);
      this.emitState(this.boards.some((b) => b.ready) ? 'connected' : 'disconnected', friendlyError(err));
      throw err;
    }
  }

  private makeBoard(device: BluetoothDevice, hand: number): Board {
    const b: Board = {
      device,
      hand,
      tx: null,
      rx: null,
      want: true,
      ready: false,
      writeChain: Promise.resolve(),
      minOffset: Infinity,
      onNotify: (ev) => this.handleNotify(b, ev),
      onDisconnect: () => void this.handleDisconnect(b),
    };
    device.addEventListener('gattserverdisconnected', b.onDisconnect);
    return b;
  }

  /** 이미 고른 기기에 GATT 연결 → NUS 특성 찾기 → notify 구독 */
  private async attach(b: Board): Promise<void> {
    const server = await b.device.gatt!.connect();
    const service = await server.getPrimaryService(NUS_SERVICE);
    b.tx = await service.getCharacteristic(NUS_TX);
    b.rx = await service.getCharacteristic(NUS_RX);
    b.tx.addEventListener('characteristicvaluechanged', b.onNotify);
    await b.tx.startNotifications();
    b.ready = true;
    b.minOffset = Infinity; // 다시 붙으면 보드가 재부팅됐을 수도 있으니 시계 변환을 새로
    this.emitState('connected');
    void this.write(b, CMD.info); // 새 펌웨어는 저장된 손을 PKT_INFO로 답한다 (옛 펌웨어는 무시)
    void this.readBattery(server);
  }

  private async withRetry(b: Board, fn: () => Promise<void>, tries: number): Promise<void> {
    for (let i = 1; ; i++) {
      try {
        return await fn();
      } catch (err) {
        if (i >= tries || !b.want) throw err;
        b.device.gatt?.disconnect();
        this.emitState('connecting', `다시 시도 ${i}/${tries - 1}`);
        await new Promise((res) => setTimeout(res, 400 * i));
      }
    }
  }

  /** 상태 알림. connected면 detail에 스틱 이름 · 개수 */
  private emitState(s: ConnState, detail?: string): void {
    if (s === 'connected' && detail === undefined) {
      const n = this.boards.filter((b) => b.ready).length;
      detail = n >= 2 ? `스틱 ${n}개 (오른손 · 왼손)` : (this.boards.find((b) => b.ready)?.device.name ?? DEVICE_NAME);
    }
    this.onState(s, detail);
  }

  /** 오른손 ↔ 왼손 바꾸기 (스틱 두 개일 때) */
  swapHands(): void {
    if (this.boards.length === 1) this.boards[0].hand = 1 - this.boards[0].hand;
    else for (const b of this.boards) b.hand = 1 - b.hand;
    for (const b of this.boards) saveHand(b.device.id, b.hand);
    this.emitState('connected');
  }

  /**
   * 지금 화면의 손을 보드에 저장한다 (명령 L / R). 보드는 저장 후 0.5초 뒤 다시 켜지고(BLE 이름이 바뀜),
   * 연결은 자동으로 다시 붙는다. 다음부터는 어느 브라우저 · 어느 순서로 연결해도 같은 손이 된다.
   */
  saveHandsToBoards(): void {
    for (const b of this.boards) {
      if (b.boardHand === b.hand) continue;
      void this.write(b, b.hand === 1 ? CMD.saveLeft : CMD.saveRight);
    }
  }

  // 보드가 알려 준 손 반영. 그 손 칸을 다른 보드가 쓰고 있으면:
  //   그 보드의 손이 보드 저장값이 아니면(연결 순서로 정한 것) 서로 바꾸고, 둘 다 보드 저장값이면(둘 다 R 등) 그대로 둔다.
  private applyBoardHand(b: Board, h: number): void {
    b.boardHand = h;
    if (h !== 0 && h !== 1) return;
    if (b.hand !== h) {
      const other = this.boards.find((x) => x !== b && x.hand === h);
      if (!other) b.hand = h;
      else if (other.boardHand !== h) {
        other.hand = b.hand;
        b.hand = h;
        saveHand(other.device.id, other.hand);
      }
      saveHand(b.device.id, b.hand);
    }
    this.emitState(this.boards.some((x) => x.ready) ? 'connected' : 'disconnected');
  }

  /** 자동으로 다시 붙이는 중이면 true (위 메뉴가 맞추기 안내를 다시 띄우지 않게) */
  restoring = false;

  /**
   * 지난번에 연결해 둔 스틱에 선택 창 없이 다시 붙는다 (페이지 열릴 때 한 번). 위 [설명] 참고.
   * 기다리는 시간은 스틱마다 최대 waitMs. 못 붙은 스틱은 기억에 남겨 둬서 다음에 또 시도한다.
   */
  async restore(waitMs = 12000): Promise<RestoreResult> {
    const ids = loadKeep();
    const bt = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> };
    if (!ids.length) return { restored: 0, remembered: 0, unsupported: false };
    if (!bt?.getDevices) return { restored: 0, remembered: ids.length, unsupported: true };
    let devices: BluetoothDevice[];
    try {
      devices = (await bt.getDevices()).filter((d) => ids.includes(d.id));
    } catch {
      return { restored: 0, remembered: ids.length, unsupported: true };
    }
    if (!devices.length) return { restored: 0, remembered: ids.length, unsupported: true };
    this.restoring = true;
    this.emitState('connecting', '지난번 스틱에 다시 붙는 중');
    const results = await Promise.all(devices.map((d) => this.restoreOne(d, waitMs)));
    const restored = results.filter(Boolean).length;
    this.emitState(this.boards.some((b) => b.ready) ? 'connected' : 'disconnected');
    this.restoring = false;
    const noWatch = !('watchAdvertisements' in (devices[0] as object));
    return { restored, remembered: ids.length, unsupported: false, noWatch };
  }

  private async restoreOne(device: BluetoothDevice, waitMs: number): Promise<boolean> {
    if (this.phone || this.boards.some((b) => b.device.id === device.id) || this.boards.length >= MAX_STICKS) return false;
    const used = new Set(this.boards.map((b) => b.hand));
    const saved = loadHands()[device.id];
    const named = device.name === DEVICE_NAME_LEFT ? 1 : undefined;
    const hand = [named, saved].find((h) => h !== undefined && !used.has(h)) ?? [0, 1].find((h) => !used.has(h))!;
    const board = this.makeBoard(device, hand);
    this.boards.push(board);
    const deadline = performance.now() + waitMs;
    // 1) 바로 붙어 보기 (방금까지 연결돼 있던 보드면 대개 된다)
    try {
      await this.attach(board);
      return true;
    } catch {
      // 2) 보드 광고를 기다렸다가 붙기
    }
    const dev = device as BluetoothDevice & { watchAdvertisements?: (o?: { signal?: AbortSignal }) => Promise<void> };
    const abort = new AbortController();
    const seen = new Promise<void>((res) => {
      (device as unknown as EventTarget).addEventListener('advertisementreceived', () => res(), { once: true });
      dev.watchAdvertisements?.({ signal: abort.signal }).catch(() => {});
    });
    while (board.want && performance.now() < deadline) {
      const left = deadline - performance.now();
      await Promise.race([seen, new Promise((r) => setTimeout(r, Math.min(2000, left)))]);
      try {
        await this.attach(board);
        abort.abort();
        return true;
      } catch {
        // 다음 시도
      }
    }
    abort.abort();
    this.removeBoard(board);
    return false;
  }

  /** 폰 단독 모드인지 */
  get isPhone(): boolean {
    return this.phone !== null;
  }

  /**
   * 폰 단독 모드: 보드 대신 이 폰의 센서로 타격 · 방향을 만든다. 이벤트는 보드와 똑같이 onHit · onMotion으로 온다.
   * iOS 권한 요청 때문에 반드시 버튼 클릭 핸들러 안에서, 다른 await보다 먼저 부를 것.
   */
  async connectPhone(): Promise<void> {
    if (this.phone) return;
    if (this.boards.length) this.disconnect();
    const p = new PhoneStick();
    p.onHit = (e) => this.onHit(e);
    p.onMotion = (m) => this.onMotion(m);
    p.onAxis = (r) => this.onAxis(r);
    p.onFail = (reason) => {
      if (this.phone !== p) return;
      this.stopPhone();
      this.onState('disconnected', reason);
    };
    this.phone = p;
    this.onState('connecting');
    try {
      await p.start();
    } catch (err) {
      this.stopPhone();
      this.onState('disconnected', err instanceof Error ? err.message : String(err));
      throw err;
    }
    if (this.phone === p) this.onState('connected', '📱 폰 센서');
  }

  private stopPhone(): void {
    this.phone?.stop();
    this.phone = null;
  }

  /** 전부 끊기 */
  disconnect(): void {
    if (this.phone) {
      this.stopPhone();
      this.onState('disconnected');
      return;
    }
    for (const b of [...this.boards]) {
      b.want = false;
      setKeep(b.device.id, false);
      if (b.device.gatt?.connected) b.device.gatt.disconnect();
      else this.removeBoard(b);
    }
    if (!this.boards.length) this.onState('disconnected');
  }

  /** 스틱 하나만 끊기 */
  disconnectHand(hand: number): void {
    const b = this.boards.find((x) => x.hand === hand);
    if (!b) return;
    b.want = false;
    setKeep(b.device.id, false);
    if (b.device.gatt?.connected) b.device.gatt.disconnect();
    else {
      this.removeBoard(b);
      this.emitState(this.boards.some((x) => x.ready) ? 'connected' : 'disconnected');
    }
  }

  /** 보드에 한 글자 명령 보내기 (CMD 참고). 연결된 스틱 모두에게. 연결 전이면 아무것도 하지 않는다 */
  send(cmd: string): Promise<void> {
    if (this.phone) {
      this.phone.command(cmd);
      return Promise.resolve();
    }
    return Promise.all(this.boards.map((b) => this.write(b, cmd))).then(() => undefined);
  }

  /** 한 스틱에만 명령 보내기 */
  sendTo(hand: number, cmd: string): Promise<void> {
    if (this.phone) return this.send(cmd);
    const b = this.boards.find((x) => x.hand === hand);
    return b ? this.write(b, cmd) : Promise.resolve();
  }

  private write(b: Board, cmd: string): Promise<void> {
    const rx = b.rx;
    if (!rx) return Promise.resolve();
    const data = new TextEncoder().encode(cmd);
    b.writeChain = b.writeChain
      .then(() => rx.writeValueWithoutResponse(data))
      .catch((err) => console.warn('명령 전송 실패', cmd, err));
    return b.writeChain;
  }

  private async readBattery(server: BluetoothRemoteGATTServer): Promise<void> {
    try {
      const svc = await server.getPrimaryService('battery_service');
      const ch = await svc.getCharacteristic('battery_level');
      const v = await ch.readValue();
      this.onBattery(v.getUint8(0));
    } catch {
      // 1단계 펌웨어는 배터리 서비스가 없음 (USB 전원)
      this.onBattery('none');
    }
  }

  // 수신 경로: 시각 기록 → 파싱 → 콜백. 여기서 await 등 지연 요소를 넣지 않는다.
  // [설명] 보드가 notify를 보낼 때마다 브라우저가 이 함수를 부른다.
  //   performance.now()는 페이지가 열린 뒤 경과 시간(ms, 소수점까지)으로, 지연 측정용이다.
  private handleNotify(b: Board, ev: Event): void {
    const receivedAt = performance.now();
    const ch = ev.target as BluetoothRemoteGATTCharacteristic;
    const dv = ch.value;
    if (!dv) return;
    for (const hit of parsePackets(dv, receivedAt)) {
      // 보드 시계 → 페이지 시계 (보드마다 따로). 위 [설명] 참고
      b.minOffset = Math.min(b.minOffset, receivedAt - hit.boardMs);
      this.onHit({ ...hit, hand: b.hand, boardMs: hit.boardMs + b.minOffset });
    }
    for (const m of parseMotions(dv, receivedAt)) this.onMotion({ ...m, hand: b.hand });
    for (let off = 0; off + PACKET_SIZE <= dv.byteLength; off += PACKET_SIZE) {
      if (dv.getUint8(off) === PKT_LEARN) {
        const st = dv.getUint8(off + 3);
        this.onLearn({ hand: b.hand, hits: dv.getUint8(off + 1), need: dv.getUint8(off + 2), state: st === 1 ? 'ok' : st === 2 ? 'fail' : 'run', why: dv.getUint8(off + 4) });
      }
      if (dv.getUint8(off) === PKT_INFO) {
        b.axisSaved = dv.getUint8(off + 4) === 1;
        this.applyBoardHand(b, dv.getUint8(off + 1));
      }
      if (dv.getUint8(off) !== PKT_AXIS) continue;
      const v = (k: number) => dv.getInt16(off + 2 + k * 2, true) / 10000;
      if (dv.getUint8(off + 1) === 1) b.axisSaved = true;
      this.onAxis({ ok: dv.getUint8(off + 1) === 1, axis: [v(0), v(1), v(2)], hand: b.hand });
    }
  }

  // 끊김: 사용자가 끊은 게 아니면 같은 기기에 다시 붙는다 (선택 창 없이). 0.5초 · 1초 · 2초 · 3초 · 5초 간격으로 5번
  private async handleDisconnect(b: Board): Promise<void> {
    b.tx?.removeEventListener('characteristicvaluechanged', b.onNotify);
    b.tx = null;
    b.rx = null;
    b.ready = false;
    const name = HAND_NAME[b.hand] ?? '스틱';
    if (!b.want) {
      this.removeBoard(b);
      this.emitState(this.boards.some((x) => x.ready) ? 'connected' : 'disconnected');
      return;
    }
    const waits = [500, 1000, 2000, 3000, 5000];
    for (let i = 0; i < waits.length && b.want; i++) {
      this.emitState('connecting', `${name} 스틱 연결이 끊겨 다시 붙는 중 ${i + 1}/${waits.length}`);
      await new Promise((res) => setTimeout(res, waits[i]));
      if (!b.want) break;
      try {
        await this.attach(b);
        return;
      } catch {
        // 다음 시도
      }
    }
    b.want = false;
    this.removeBoard(b);
    this.emitState(
      this.boards.some((x) => x.ready) ? 'connected' : 'disconnected',
      `${name} 스틱 연결이 끊어졌습니다 — 보드 전원 · 거리를 확인하고 다시 연결하세요`,
    );
  }

  private removeBoard(b: Board): void {
    b.tx?.removeEventListener('characteristicvaluechanged', b.onNotify);
    b.device.removeEventListener('gattserverdisconnected', b.onDisconnect);
    b.tx = null;
    b.rx = null;
    b.ready = false;
    this.boards = this.boards.filter((x) => x !== b);
  }
}

/** 브라우저 오류 문구를 이해하기 쉽게 */
function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/cancel/i.test(msg)) return '기기 선택을 취소했습니다';
  if (/GATT|connect/i.test(msg)) return `연결 실패 — 보드를 껐다 켜고 다시 눌러 보세요 (${msg})`;
  return msg;
}
