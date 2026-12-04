// 모든 페이지 공통 위 메뉴 + 스틱 연결 · 맞추기 안내
//
// [한눈에 보기]
//   ┌ 🥁 Air Band │ 🥁 드럼  🎼 클래식  🧠 머신러닝 │                [🟢 스틱 연결됨 ▾] ┐
//   └ (드럼일 때만) 리듬 게임 · 드럼 키트 · 패드 · 녹음                                    ┘
//
//   스틱 버튼 하나로 연결 · 맞추기 · 드럼 간격 · 끊기를 다 한다. 처음 연결하면 3단계 안내(위저드)가 뜬다:
//     ① 축 맞추기(처음 한 번, 스틱 세우기) → ② 정면 맞추기(화면 쪽 겨누기) → ③ 쳐 보기(방향마다 드럼 확인)
//
// [설명] 페이지 코드와 붙이는 법
//   1) 페이지 맨 처음에 mountHeader('kit') — 위 메뉴를 그리고, 예전 페이지 코드가 찾는 버튼(#connect · #phone · #status)을
//      숨겨서 만들어 둔다. 페이지의 연결 코드는 그대로 두고, 보이는 메뉴가 그 숨은 버튼을 눌러 준다.
//   2) 페이지가 conn.onState 등을 다 정한 뒤 attachStick(conn, {...}) — 그 콜백들을 감싸서 메뉴 · 안내도 같이 갱신한다.

import './header.css';
import { CMD, HAND_NAME, MAX_STICKS, webBluetoothSupport, type AirBandConnection, type ConnState } from '../ble';
import { CRASH_PRESETS, ZONE_PRESETS, getCrashHeight, getZoneWidth, setCrashHeight, setZoneWidth, zoneCommands, type CrashHeight, type ZoneWidth } from '../motion';
import { isDevMode, setDevMode } from '../debuglog';
import { DRUM_INFO } from '../drums';

export type PageId = 'home' | 'rhythm' | 'kit' | 'pads' | 'conduct' | 'kendo' | 'tinyml';

const CATS: { id: string; icon: string; label: string; pages: { id: PageId; href: string; label: string }[] }[] = [
  {
    id: 'drum',
    icon: '🥁',
    label: '드럼',
    pages: [
      { id: 'rhythm', href: 'rhythm.html', label: '🎮 리듬 게임' },
      { id: 'kit', href: 'kit.html', label: '🥁 드럼 키트' },
      { id: 'pads', href: 'pads.html', label: '🎛 패드 · 녹음' },
    ],
  },
  { id: 'classic', icon: '🎼', label: '지휘', pages: [{ id: 'conduct', href: 'conduct.html', label: '🎼 지휘하기' }] },
  { id: 'kendo', icon: '⚔️', label: '검도', pages: [{ id: 'kendo', href: 'kendo.html', label: '⚔️ 검도 게임' }] },
  { id: 'ml', icon: '🧠', label: '머신러닝', pages: [{ id: 'tinyml', href: 'tinyml.html', label: '🧠 TinyML 내 스윙 학습' }] },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

let stickBtn: HTMLButtonElement;
/** 스틱이 하나만 연결돼 있을 때 보이는 "➕ 왼손 스틱" 버튼 (두 번째 스틱을 메뉴 안에 숨기지 않고 바로 보이게) */
let addBtn: HTMLButtonElement;
let pop: HTMLDivElement;
/** "스틱 2개"로 연결을 시작했으면 true → 첫 스틱이 붙으면 맞추기 안내 대신 두 번째 스틱 연결을 권한다 */
let wantTwo = false;

/** 위 메뉴를 페이지 맨 위에 넣는다. 페이지 스크립트의 첫 줄에서 부를 것 (예전 #connect 등을 찾기 전에) */
export function mountHeader(page: PageId): void {
  // 글꼴: Pretendard (한글이 또렷한 무료 글꼴). 못 받아도 시스템 글꼴로
  if (!document.getElementById('ab-font')) {
    const l = document.createElement('link');
    l.id = 'ab-font';
    l.rel = 'stylesheet';
    l.href = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
    document.head.append(l);
  }
  document.body.classList.add('ab-app');
  const cat = CATS.find((c) => c.pages.some((p) => p.id === page));

  const top = el('header', 'ab-top');
  const brand = el('a', 'ab-brand', '<span class="ab-logo">🥁</span><b>Air Band</b>');
  brand.href = './';
  const tabs = el('nav', 'ab-tabs');
  for (const c of CATS) {
    const a = el('a', c === cat ? 'on' : '', `<span>${c.icon}</span>${c.label}`);
    a.href = c.pages[0].href;
    tabs.append(a);
  }
  const stick = el('div', 'ab-stick');
  stickBtn = el('button', 'ab-stick-btn') as HTMLButtonElement;
  stickBtn.type = 'button';
  addBtn = el('button', 'ab-add-btn') as HTMLButtonElement;
  addBtn.type = 'button';
  addBtn.hidden = true;
  // [주의] 블루투스 기기 고르기 창은 사용자 클릭 안에서만 열린다 → 두 번째 스틱도 버튼을 한 번 더 눌러야 한다
  addBtn.addEventListener('click', () => {
    pop.hidden = true;
    conn?.connect().catch((err) => console.warn('두 번째 스틱 연결 실패', err));
  });
  pop = el('div', 'ab-pop') as HTMLDivElement;
  pop.hidden = true;
  stick.append(addBtn, stickBtn, pop);
  top.append(brand, tabs, stick);

  // 예전 페이지 코드가 찾는 요소들 (보이지 않게)
  const compat = el('div', 'ab-compat');
  compat.hidden = true;
  compat.innerHTML = `<button id="connect"></button><button id="phone"></button><b id="status" data-state="disconnected"></b>`;
  top.append(compat);

  document.body.prepend(top);
  if (cat && cat.pages.length > 1) {
    const sub = el('nav', 'ab-sub');
    for (const p of cat.pages) {
      const a = el('a', p.id === page ? 'on' : '', p.label);
      a.href = p.href;
      sub.append(a);
    }
    top.after(sub);
  }
  // 예전 페이지 머리말(header)은 숨긴다 (페이지별 버튼 중 필요한 것만 페이지가 다시 보여 줌)
  for (const h of document.querySelectorAll('body > header:not(.ab-top):not(.page-bar)')) (h as HTMLElement).hidden = true;

  renderStickBtn('disconnected');
  stickBtn.addEventListener('click', () => togglePop());
  document.addEventListener('pointerdown', (ev) => {
    if (!pop.hidden && !stick.contains(ev.target as Node)) pop.hidden = true;
  });
}

// ---------------------------------------------------------------------------
// 스틱 버튼 · 팝업
// ---------------------------------------------------------------------------
interface StickOpts {
  /** 'stick' 드럼 스틱, 'baton' 지휘봉, 'sword' 검도 죽도 */
  kind?: 'stick' | 'baton' | 'sword';
  /** 드럼 간격 설정을 보여 주고 연결 때 보드에 보낼지 */
  zones?: boolean;
  /** 처음 연결하면 맞추기 안내를 자동으로 열지 */
  autoWizard?: boolean;
}
let conn: AirBandConnection | null = null;
let opts: Required<StickOpts> = { kind: 'stick', zones: true, autoWizard: true };
let state: ConnState = 'disconnected';
let detail = '';
const noun = () => (opts.kind === 'baton' ? '지휘봉' : opts.kind === 'sword' ? '죽도' : '스틱');

/** 지금 연결된 스틱 수 (보드 기준. 폰이면 1) */
const stickN = () => conn?.stickCount ?? 0;

function renderStickBtn(s: ConnState): void {
  stickBtn.dataset.state = s;
  stickBtn.innerHTML =
    s === 'connected'
      ? `<i class="dot"></i>${stickN() >= 2 ? `${noun()} ${stickN()}개` : noun()} 연결됨 <span class="car">▾</span>`
      : s === 'connecting'
        ? `<i class="dot"></i>연결 중…`
        : `<i class="dot"></i>${noun()} 연결`;
  renderAddBtn();
}

function renderAddBtn(): void {
  if (!addBtn) return;
  const list = conn?.sticks ?? [];
  const show = state === 'connected' && !!conn && !conn.isPhone && opts.kind === 'stick' && list.length > 0 && list.length < MAX_STICKS && webBluetoothSupport().ok;
  addBtn.hidden = !show;
  if (!show) return;
  addBtn.innerHTML = `➕ ${HAND_NAME[1 - list[0].hand]} ${noun()}`;
  addBtn.title = '두 번째 보드 전원을 켜고 누르세요 — 목록에서 아직 연결 안 된 AirBand를 고르면 됩니다';
  addBtn.classList.toggle('pulse', wantTwo);
}

function togglePop(force?: boolean): void {
  const open = force ?? pop.hidden;
  if (!open) {
    pop.hidden = true;
    return;
  }
  pop.innerHTML = '';
  if (state === 'connected') {
    pop.append(el('div', 'ab-pop-title', `✅ ${detail || noun() + ' 연결됨'}`));
    if (conn && !conn.isPhone && opts.kind === 'stick') pop.append(handList());
    const cal = el('button', 'ab-item', `<b>🎯 ${noun()} 맞추기</b><small>방향이 안 맞을 때 · 축 · 정면 다시</small>`);
    cal.addEventListener('click', () => {
      pop.hidden = true;
      openWizard(1);
    });
    pop.append(cal);
    if (opts.zones) pop.append(zoneControl());
    const off = el('button', 'ab-item danger', `<b>연결 끊기</b>`);
    off.addEventListener('click', () => {
      pop.hidden = true;
      clickCompat('connect');
    });
    pop.append(off);
  } else {
    const bt = webBluetoothSupport();
    pop.append(el('div', 'ab-pop-title', `무엇으로 칠까요?`));
    const board = el('button', 'ab-item', `<b>🥢 누코드 ${noun()}${opts.kind === 'stick' ? ' 1개' : ''}</b><small>블루투스로 AirBand 연결 (PC · 안드로이드 크롬)</small>`) as HTMLButtonElement;
    board.disabled = !bt.ok;
    board.addEventListener('click', () => {
      pop.hidden = true;
      wantTwo = false;
      clickCompat('connect');
    });
    pop.append(board);
    if (opts.kind === 'stick') {
      const two = el('button', 'ab-item', `<b>🥢🥢 누코드 ${noun()} 2개 (양손)</b><small>보드 두 개 전원을 켜고 → 하나씩 차례로 고르기 (처음 = 오른손)</small>`) as HTMLButtonElement;
      two.disabled = !bt.ok;
      two.addEventListener('click', () => {
        pop.hidden = true;
        wantTwo = true;
        clickCompat('connect');
      });
      pop.append(two);
    }
    const phone = el('button', 'ab-item', `<b>📱 이 폰을 ${noun()}으로</b><small>보드 없이 폰을 쥐고 휘두르기 (폰에서)</small>`);
    phone.addEventListener('click', () => {
      pop.hidden = true;
      clickCompat('phone');
    });
    pop.append(phone);
    if (!bt.ok) pop.append(el('p', 'ab-note', bt.reason!));
    pop.append(el('p', 'ab-note', '센서가 없어도 키보드 · 마우스 · 터치로 할 수 있어요'));
  }
  // 개발자 모드: 연주 기록 · 일치도 분석 · 실시간 각도 (debuglog.ts). 켜고 끄면 페이지를 다시 연다
  const dev = isDevMode();
  const devBtn = el('button', 'ab-item ab-dev', `<b>🔧 개발자 모드 ${dev ? '끄기' : '켜기'}</b><small>${dev ? '지금 켜짐 — 연주 기록 · 분석 중' : '연주 기록 · 드럼별 일치도 · 실시간 각도 표시'}</small>`);
  devBtn.addEventListener('click', () => {
    setDevMode(!dev);
    location.reload();
  });
  pop.append(devBtn);
  pop.hidden = false;
}

/** 스틱 목록 (오른손 · 왼손) + 바꾸기 + 두 번째 스틱 연결 */
function handList(): HTMLElement {
  const box = el('div', 'ab-hands');
  const list = conn!.sticks;
  for (const s of list) {
    const row = el('div', 'ab-hand', `<i class="dot ${s.ready ? 'on' : ''}"></i><b>${s.hand === 0 ? '🫱' : '🫲'} ${HAND_NAME[s.hand]}</b><small>${s.name}${s.ready ? '' : ' · 다시 붙는 중'}</small>`);
    const off = el('button', 'ab-mini', '끊기') as HTMLButtonElement;
    off.title = `${HAND_NAME[s.hand]} 스틱만 끊기`;
    off.addEventListener('click', () => {
      pop.hidden = true;
      conn?.disconnectHand(s.hand);
    });
    row.append(off);
    box.append(row);
  }
  if (list.length) {
    const swap = el('button', 'ab-item', `<b>⇄ 왼손 · 오른손 바꾸기</b><small>${list.length >= 2 ? '친 손과 화면의 손이 반대일 때' : '이 스틱을 왼손으로 쓸 때'}</small>`);
    swap.addEventListener('click', () => {
      conn?.swapHands();
      togglePop(true);
    });
    box.append(swap);
    // 보드에 저장된 손이 화면의 손과 다르면(또는 아직 모르면) 보드에 저장하라고 권한다 — 다음부터 연결 순서와 상관없이 같은 손
    const unsaved = list.filter((s) => s.boardHand !== s.hand);
    if (unsaved.length) {
      const save = el('button', 'ab-item', `<b>💾 이 손 설정을 보드에 저장</b><small>${unsaved.map((s) => HAND_NAME[s.hand]).join(' · ')} 보드가 잠깐 다시 켜지고 자동으로 다시 붙어요 (새 펌웨어 필요)</small>`);
      save.addEventListener('click', () => {
        conn?.saveHandsToBoards();
        pop.hidden = true;
        toast('💾 보드에 손을 저장했어요 — 보드가 다시 켜지는 동안 2~3초 기다려 주세요');
      });
      box.append(save);
    }
  }
  if (list.length < MAX_STICKS) {
    const add = el('button', 'ab-item add', `<b>➕ 두 번째 스틱 연결 (${HAND_NAME[list.length ? 1 - list[0].hand : 0]})</b><small>두 번째 보드 전원을 켜고, 목록에서 아직 연결 안 된 AirBand를 고르세요</small>`) as HTMLButtonElement;
    add.disabled = !webBluetoothSupport().ok;
    add.addEventListener('click', () => {
      pop.hidden = true;
      conn?.connect().catch((err) => console.warn('두 번째 스틱 연결 실패', err));
    });
    box.append(add);
  }
  return box;
}

function zoneControl(): HTMLElement {
  const box = el('div', 'ab-zone', `<b>↔ 드럼 간격</b><small>스틱을 크게 휘두르면 넓게</small>`);
  const seg = el('div', 'ab-seg');
  for (const w of [1, 2, 3] as ZoneWidth[]) {
    const b = el('button', getZoneWidth() === w ? 'on' : '', `${ZONE_PRESETS[w].label}<small>${ZONE_PRESETS[w].side}°</small>`);
    b.addEventListener('click', () => {
      setZoneWidth(w);
      void conn?.send(zoneCommands());
      for (const x of seg.children) x.classList.toggle('on', x === b);
    });
    seg.append(b);
  }
  box.append(seg);
  box.append(el('b', 'ab-zone-sub', '↑ 크래시 높이'), el('small', '', '크래시가 잘 안 나오면 낮게, 스네어가 크래시로 나오면 높게'));
  const seg2 = el('div', 'ab-seg');
  for (const h of [1, 2, 3] as CrashHeight[]) {
    const b = el('button', getCrashHeight() === h ? 'on' : '', `${CRASH_PRESETS[h].label}<small>${CRASH_PRESETS[h].up}°</small>`);
    b.addEventListener('click', () => {
      setCrashHeight(h);
      void conn?.send(zoneCommands());
      for (const x of seg2.children) x.classList.toggle('on', x === b);
    });
    seg2.append(b);
  }
  box.append(seg2);
  return box;
}

/** 페이지의 숨은 버튼 누르기 (페이지의 연결 코드가 오디오 켜기 · 연결 · 끊기를 한다) */
function clickCompat(id: 'connect' | 'phone'): void {
  (document.getElementById(id) as HTMLButtonElement | null)?.click();
}

// ---------------------------------------------------------------------------
// 페이지 연결
// ---------------------------------------------------------------------------
export function attachStick(c: AirBandConnection, o: StickOpts = {}): void {
  conn = c;
  opts = { kind: 'stick', zones: true, autoWizard: true, ...o };
  const pageState = c.onState;
  let lastCount = 0;
  c.onState = (s, d) => {
    // 스틱 하나가 다시 붙는 중이어도 다른 스틱이 살아 있으면 연결된 것으로 본다 (페이지에도 그렇게 알림)
    if (s === 'connecting' && c.stickCount > 0) {
      if (d) toast(d);
      s = 'connected';
      d = undefined;
    }
    pageState(s, d);
    const grew = s === 'connected' && c.stickCount > lastCount && lastCount > 0;
    lastCount = s === 'connected' ? c.stickCount : 0;
    state = s;
    if (s === 'connected' && d) detail = `연결됨 · ${d}`;
    else if (s !== 'connected') detail = '';
    renderStickBtn(s);
    if (!pop.hidden && s !== 'connecting') togglePop(true);
    if (s === 'connected') {
      if (d && c.stickCount > 0 && /끊어졌/.test(d)) toast(d);
      if (opts.zones) void c.send(zoneCommands());
      if (grew) wantTwo = false;
      if (wantTwo && c.stickCount === 1 && !c.isPhone) {
        // 첫 스틱만 붙음: 바로 두 번째를 고르게 (맞추기 안내는 두 개 다 붙은 뒤에)
        toast(`✅ ${HAND_NAME[c.sticks[0]?.hand ?? 0]} 연결됨 — 이제 위의 [➕ ${HAND_NAME[1 - (c.sticks[0]?.hand ?? 0)]} ${noun()}]을 눌러 두 번째 보드를 고르세요`);
        renderAddBtn();
        return;
      }
      if (grew) {
        toast(`✅ ${noun()} ${c.stickCount}개 연결됨 — 두 ${noun()}을 같이 맞춰요`);
        if (opts.autoWizard && !c.restoring) openWizard(1);
        return;
      }
      let shown = false;
      try {
        shown = sessionStorage.getItem('airband.wizardShown') === '1';
        sessionStorage.setItem('airband.wizardShown', '1');
      } catch {
        // 저장 불가 — 매번 보여 줌
      }
      if (opts.autoWizard && !shown && !c.restoring) openWizard(1);
    } else if (s === 'disconnected') {
      closeWizard();
      if (d) toast(d);
    }
  };
  const pageLearn = c.onLearn;
  c.onLearn = (p) => {
    pageLearn(p);
    wizardLearn(p);
  };
  const pageAxis = c.onAxis;
  c.onAxis = (r) => {
    pageAxis(r);
    wizardAxis(r.ok, r.hand);
  };
  const pageMotion = c.onMotion;
  c.onMotion = (m) => {
    pageMotion(m);
    wizardAim(m.zone, m.hand ?? 0);
  };
  const pageHit = c.onHit;
  c.onHit = (e) => {
    pageHit(e);
    wizardHit(e.cls, e.hand);
  };
  // 지난번에 연결해 둔 스틱이 있으면 선택 창 없이 다시 붙인다 (새로고침 · 다른 화면으로 가도 유지)
  void c.restore().then((r) => {
    if (r.restored > 0) {
      toast(`✅ 지난번 ${noun()} ${r.restored}개에 자동으로 다시 붙었어요 — 소리가 안 나면 화면을 한 번 누르세요`);
    } else if (r.remembered > 0 && r.unsupported) {
      toast(`🔌 이 브라우저는 새로고침하면 ${noun()} 연결이 풀려요 — [${noun()} 연결]을 다시 누르거나, 크롬 주소창에 chrome://flags/#enable-web-bluetooth-new-permissions-backend 를 켜면 자동으로 다시 붙어요`, 12000);
    } else if (r.remembered > 0 && r.noWatch) {
      // 기기 목록은 받았지만 광고 기다리기(watchAdvertisements)가 없어 못 붙음 → 크롬 설정 하나 더
      toast(`🔌 자동으로 다시 붙으려면 크롬 설정이 하나 더 필요해요 — 주소창에 chrome://flags/#enable-experimental-web-platform-features 를 입력해 Enabled로 바꾸고 크롬을 다시 시작하세요. 지금은 [${noun()} 연결]을 눌러 주세요`, 15000);
    } else if (r.remembered > 0) {
      toast(`🔌 지난번 ${noun()}을 못 찾았어요 — 보드 전원을 켜고 [${noun()} 연결]을 눌러 주세요`);
    }
  });
}

/** 키보드 A / C 같은 단축키용: 안내 창을 그 단계로 연다 */
export function calibrate(step: 'axis' | 'center'): void {
  if (state !== 'connected') {
    toast(`먼저 ${noun()}을 연결하세요`);
    return;
  }
  openWizard(step === 'axis' ? 1 : 2);
}

export const stickConnected = () => state === 'connected';

// ---------------------------------------------------------------------------
// 맞추기 안내 (3단계)
// ---------------------------------------------------------------------------
let dlg: HTMLDivElement | null = null;
let step = 1;
let timer: ReturnType<typeof setInterval> | null = null;
let waitingAxis = false;
/** 축 맞추기 결과를 받은 스틱 (스틱 두 개면 둘 다 받아야 다음으로) */
const axisDone = new Map<number, boolean>();
let aimCls = -1;
const aimByHand = [-1, -1];
const triedCls = new Set<number>();
const triedHands = new Set<number>();

function closeWizard(): void {
  if (timer) clearInterval(timer);
  timer = null;
  waitingAxis = false;
  dlg?.remove();
  dlg = null;
}

/** 축 단계를 건너뛰었는지 (모든 스틱이 보드에 축을 저장해 둔 경우) */
let axisSkipped = false;
function openWizard(s: number): void {
  closeWizard();
  // 축은 스틱을 다시 붙이지 않는 한 그대로라 보드에 저장해 둔다 → 저장돼 있으면 정면 맞추기부터
  const list = conn?.sticks ?? [];
  learnMsg = '';
  learnProg.clear();
  axisSkipped = s === 1 && list.length > 0 && list.every((x) => x.axisSaved);
  if (axisSkipped) s = 2;
  step = s;
  triedCls.clear();
  triedHands.clear();
  dlg = el('div', 'ab-wiz-back') as HTMLDivElement;
  dlg.addEventListener('pointerdown', (ev) => {
    if (ev.target === dlg) closeWizard();
  });
  document.body.append(dlg);
  renderWizard();
}

function renderWizard(extra?: { count?: number; result?: 'ok' | 'fail' }): void {
  if (!dlg) return;
  const n = noun();
  const two = stickN() >= 2;
  const steps = opts.kind === 'stick' ? 3 : 2;
  const dots = Array.from({ length: steps }, (_, i) => `<i class="${i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''}"></i>`).join('');
  let body = '';
  let actions = '';
  if (step === 1) {
    body = `
      <div class="ab-ill ab-ill-up"><div class="stick"></div><div class="arrow">⬆</div></div>
      <h3>① ${n} 축 맞추기 <small>처음 한 번만</small></h3>
      <p>${two ? `<b>두 ${n} 모두</b> ` : `${n} `}끝이 <b>천장</b>을 향하게 똑바로 세우고 <b>가만히</b> 드세요.<br />센서를 어떻게 붙였든 이걸로 ${n} 방향을 알아냅니다.</p>`;
    body += `<p class="ab-small">세우기가 어려우면 → <b>🥁 휘둘러서 찾기</b>: ${n}을 화면 쪽으로 들고 <b>손목으로 드럼 치듯 12번</b> (여러 드럼을 번갈아). 팔뚝을 크게 비틀지 말고 손목으로. <i>실험 기능</i></p>`;
    if (learnMsg) body += `<div class="ab-learn">${learnMsg}</div>`;
    actions = `<button class="ghost" data-act="skip">이미 했어요 → 다음</button><button class="ghost" data-act="learn">🥁 휘둘러서 찾기</button><button class="primary" data-act="axis">세웠어요</button>`;
  } else if (step === 2) {
    body = `
      <div class="ab-ill ab-ill-front"><div class="screen">💻</div><div class="stick"></div></div>
      <h3>② 정면 맞추기</h3>
      ${axisSkipped ? `<p class="ab-small">✓ 축은 보드에 저장돼 있어서 건너뛰었어요 · <button class="ab-mini" data-act="axisagain">축 다시 맞추기</button></p>` : ''}
      <p>${two ? `<b>두 ${n} 모두</b> ` : `${n}을 `}<b>화면(노트북) 쪽</b>으로 겨누고 가만히 드세요.<br />${opts.kind === 'baton' ? '그 방향이 오케스트라 가운데가 됩니다.' : opts.kind === 'sword' ? '그 방향이 <b>정면</b>(몬스터가 오는 쪽)이 됩니다.' : '그 방향이 <b>스네어</b>(정면 북)가 됩니다.'}</p>`;
    actions = `<button class="ghost" data-act="back">이전</button><button class="primary" data-act="center">시작 (2초)</button>`;
  } else {
    const order = [2, 0, 3, 4];
    const chips = order
      .map((cls) => {
        const i = DRUM_INFO[cls];
        return `<div class="ab-chip ${aimCls === cls ? 'aim' : ''} ${triedCls.has(cls) ? 'ok' : ''}" style="--h:${(200 + cls * 70) % 360}"><b>${i.name}</b><small>${i.where}</small></div>`;
      })
      .join('');
    const hands = two
      ? `<div class="ab-handchk">${[0, 1]
          .map((h) => `<span class="${triedHands.has(h) ? 'ok' : ''}">${h === 0 ? '🫱' : '🫲'} ${HAND_NAME[h]} ${triedHands.has(h) ? '✓' : '— 쳐 보세요'}${aimByHand[h] >= 0 ? ` · ${DRUM_INFO[aimByHand[h]].name}` : ''}</span>`)
          .join('')}</div><p class="ab-small">오른손 스틱으로 쳤는데 "왼손"에 ✓가 생기면 → <button class="ab-mini" data-act="swap">⇄ 바꾸기</button></p>`
      : '';
    body = `
      <h3>③ 쳐 보기</h3>
      <p>방향마다 한 번씩 쳐 보세요. 지금 겨눈 곳이 밝게, 친 드럼에 ✓가 생깁니다.</p>
      ${hands}
      <div class="ab-chips">${chips}</div>
      <p class="ab-small">킥(큰북)은 보드 버튼 2 또는 스페이스 · 옆 드럼이 너무 쉽게/어렵게 바뀌면 간격을 바꾸세요</p>`;
    actions = `<button class="primary" data-act="done">완료</button>`;
  }
  if (extra?.count) body += `<div class="ab-count">${extra.count}</div>`;
  if (extra?.result === 'ok') body += `<div class="ab-result ok">✓ 완료</div>`;
  if (extra?.result === 'fail') body += `<div class="ab-result fail">✗ 흔들렸어요 — 가만히 들고 다시</div>`;
  dlg.innerHTML = `<div class="ab-wiz" role="dialog" aria-modal="true">
    <button class="ab-x" data-act="close" aria-label="닫기">✕</button>
    <div class="ab-dots">${dots}</div>${body}<div class="ab-act">${actions}</div></div>`;
  if (step === 3 && opts.zones) dlg.querySelector('.ab-act')!.before(zoneControl());
  for (const b of dlg.querySelectorAll<HTMLButtonElement>('[data-act]')) b.addEventListener('click', () => act(b.dataset.act!));
  if (extra?.count) for (const b of dlg.querySelectorAll<HTMLButtonElement>('.ab-act button')) b.disabled = true;
}

function act(a: string): void {
  if (a === 'close' || a === 'done') return closeWizard();
  if (a === 'swap') {
    conn?.swapHands();
    triedHands.clear();
    return renderWizard();
  }
  if (a === 'skip') return go(2);
  if (a === 'axisagain') {
    axisSkipped = false;
    return go(1);
  }
  if (a === 'back') return go(1);
  if (a === 'axis') {
    // 보드가 4초 동안 "가만히 있는 순간"을 기다렸다가 잰다 → 카운트다운에 맞출 필요 없음
    waitingAxis = true;
    axisDone.clear();
    learnMsg = '⏳ 세운 채로 잠깐 가만히… (4초 안에 가만히 있는 순간을 잡아요)';
    renderWizard();
    void conn?.send(CMD.axis);
    // 보드가 답을 안 주면(예전 펌웨어) 5초 뒤 그냥 다음으로
    setTimeout(() => {
      if (waitingAxis) wizardAxis(true);
    }, 5000);
  }
  if (a === 'learn') {
    waitingAxis = true;
    axisDone.clear();
    learnProg.clear();
    learnMsg = `🥁 지금 드럼 치듯 쳐 보세요 — 손목으로, 여러 드럼을 번갈아 (0/12)`;
    renderWizard();
    void conn?.send(CMD.learnAxis);
    // 예전 펌웨어는 w를 몰라서 아무 답이 없다
    setTimeout(() => {
      if (dlg && step === 1 && waitingAxis && learnProg.size === 0) {
        learnMsg = '⚠ 이 보드 펌웨어는 휘둘러서 찾기를 몰라요 — 펌웨어를 새로 올리거나 세우기 방법을 쓰세요';
        renderWizard();
      }
    }, 3000);
  }
  if (a === 'center') {
    countdown(2, () => {
      void conn?.send(CMD.recenter);
      renderWizard({ result: 'ok' });
      setTimeout(() => go(opts.kind === 'stick' ? 3 : 0), 700);
    });
  }
}

function go(s: number): void {
  if (s === 0) return closeWizard();
  step = s;
  renderWizard();
}

function countdown(sec: number, done: () => void): void {
  if (timer) clearInterval(timer);
  let left = sec;
  renderWizard({ count: left });
  timer = setInterval(() => {
    left--;
    if (left > 0) return renderWizard({ count: left });
    clearInterval(timer!);
    timer = null;
    done();
  }, 1000);
}

/** 축 맞추기 결과. 스틱 두 개면 둘 다 올 때까지 기다린다 (hand가 없으면 = 폰 · 시간 초과 → 바로) */
/** 휘둘러서 찾기 진행 문구 (손별) */
let learnMsg = '';
const learnProg = new Map<number, string>();
const LEARN_WHY = ['', '타격이 모자람(45초 안에 12번)', '회전 방향이 또렷하지 않음 — 손목으로 위아래 크게', '내려치는 방향이 들쭉날쭉', '스틱이 너무 세워져 있음 — 화면 쪽으로 수평 가깝게'];
function wizardLearn(p: { hand: number; hits: number; need: number; state: 'run' | 'ok' | 'fail'; why: number }): void {
  if (!dlg || step !== 1) return;
  const who = stickN() >= 2 ? `${HAND_NAME[p.hand]} ` : '';
  learnProg.set(p.hand, p.state === 'run' ? `${who}${p.hits}/${p.need}` : p.state === 'ok' ? `${who}✓` : `${who}✗ ${LEARN_WHY[p.why] ?? ''}`);
  learnMsg = `🥁 드럼 치듯 쳐 보세요 — ${[...learnProg.values()].join(' · ')}`;
  renderWizard();
}

function wizardAxis(ok: boolean, hand?: number): void {
  if (!dlg || !waitingAxis) return;
  if (hand !== undefined) {
    axisDone.set(hand, ok);
    if (axisDone.size < stickN()) return;
    ok = [...axisDone.values()].every(Boolean);
  }
  waitingAxis = false;
  if (ok) learnMsg = '';
  renderWizard({ result: ok ? 'ok' : 'fail' });
  if (ok) setTimeout(() => go(2), 700);
}

function wizardAim(cls: number, hand: number): void {
  if (!dlg || step !== 3) return;
  const changed = aimByHand[hand] !== cls || (hand === 0 && aimCls !== cls);
  aimByHand[hand] = cls;
  if (hand === 0 || stickN() < 2) aimCls = cls;
  if (changed) renderWizard();
}

function wizardHit(cls: number, hand: number): void {
  if (!dlg || step !== 3) return;
  triedCls.add(cls);
  triedHands.add(hand);
  renderWizard();
}

// ---------------------------------------------------------------------------
// 짧은 알림
// ---------------------------------------------------------------------------
export function toast(msg: string, ms = 3200): void {
  const t = el('div', 'ab-toast', msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 500);
}
