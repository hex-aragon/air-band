// 검도 게임: 다가오는 몬스터에게 표지판의 검도 기술(머리 · 손목 · 허리 · 찌름)을 써서 물리친다
//
// [한눈에 보기]
//   스틱(보드) ─BLE─▶ 모션 25Hz ─▶ SwingDetector(swing.ts) ─▶ 기술 ─┐
//                └ 타격 패킷(휘두름 끝) ─────────────────────────────┤
//   키보드 ↑/W 머리 · ↓/S 손목 · ←→/AD 허리 · 스페이스 찌름 ─────────┼─▶ strike(기술) ─▶ 칠 거리 안의 가장 가까운 몬스터
//   마우스 · 터치 밀기(아래 = 머리, 비스듬히 = 손목, 옆 = 허리, 톡 = 찌름) ┘      맞는 기술이면 쓰러뜨림 · 점수 · 콤보
//
//   몬스터는 멀리서 걸어온다. 발밑 고리가 초록이 되면 칠 거리. 너무 가까이 오면 공격당해 체력이 준다.
//   단계(5단계)마다 빨라지고 기술이 늘어난다(1 머리 · 허리 → 2 손목 → 3 찌름). 3 · 5단계 끝엔 기술 여러 개를 연달아 써야 하는 대장.
//   "기술 연습"은 몬스터가 칠 거리에서 기다려 준다 (공격 없음).

import { mountHeader, attachStick, calibrate, stickConnected } from '../ui/header';
mountHeader('kendo');

import { AirBandConnection, CMD } from '../ble';
import { SwingDetector, TECH_INFO, type Tech, type Swing, type Quality } from './swing';
import { KendoScene, webglOk, type MonsterKind, type MonsterView } from './scene';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------------------
// 규칙 상수
// ---------------------------------------------------------------------------
/** 몬스터가 나타나는 거리 (m) */
const SPAWN_DIST = 17;
/** 칠 수 있는 거리 (m): 이 사이에 있을 때 기술이 닿는다 */
const RANGE_NEAR = 1.3;
const RANGE_FAR = 3.9;
/** 가장 좋은 거리 (여기서 치면 점수 최고) */
const SWEET = 2.5;
/** 이보다 가까우면 몬스터가 공격 */
const ATTACK_DIST = 1.1;
const MAX_HP = 5;
const STAGES = 5;

interface Stage {
  count: number;
  speed: number; // m/s
  every: number; // 몇 초마다 나오나
  techs: Tech[];
  boss: number; // 대장 기술 수 (0 = 대장 없음)
}
/** 쉬운 모드 단계: 머리(세로) · 허리(가로)만 */
const SIMPLE_STAGE: Stage[] = [
  { count: 6, speed: 1.9, every: 2.6, techs: ['men'], boss: 0 },
  { count: 9, speed: 2.2, every: 2.3, techs: ['men', 'do'], boss: 2 },
  { count: 12, speed: 2.6, every: 2.0, techs: ['men', 'do'], boss: 3 },
  { count: 14, speed: 3.0, every: 1.8, techs: ['men', 'do'], boss: 4 },
  { count: 16, speed: 3.4, every: 1.6, techs: ['men', 'do'], boss: 5 },
];
const FULL_STAGE: Stage[] = [
  // 실제 검도를 배우는 순서: 머리 → 손목 → 허리 → 찌름
  { count: 6, speed: 1.9, every: 2.6, techs: ['men'], boss: 0 },
  { count: 9, speed: 2.3, every: 2.3, techs: ['men', 'kote'], boss: 2 },
  { count: 12, speed: 2.7, every: 2.0, techs: ['men', 'kote', 'do'], boss: 4 },
  { count: 14, speed: 3.0, every: 1.8, techs: ['men', 'do', 'kote', 'tsuki'], boss: 0 },
  { count: 16, speed: 3.4, every: 1.6, techs: ['men', 'do', 'kote', 'tsuki'], boss: 6 },
];

/** 2단 기술: 손목-머리 · 머리-머리 · 손목-허리 · 머리-허리 · 찌름-머리 */
const BOSS_COMBOS: Tech[][] = [
  ['kote', 'men'],
  ['men', 'men'],
  ['kote', 'do'],
  ['men', 'do'],
  ['tsuki', 'men'],
];

interface Monster extends MonsterView {
  speed: number;
  /** 기술 연습용: 칠 거리에서 멈춰 기다림 */
  waits: boolean;
}

type Mode = 'menu' | 'play' | 'practice' | 'result';

// ---------------------------------------------------------------------------
// 상태
// ---------------------------------------------------------------------------
let mode: Mode = 'menu';
let monsters: Monster[] = [];
let nextId = 1;
let stage = 0;
let spawned = 0;
let nextSpawnAt = 0;
let bossSpawned = false;
let hp = MAX_HP;
let score = 0;
let combo = 0;
let maxCombo = 0;
const techCount: Record<Tech, number> = { men: 0, kote: 0, do: 0, tsuki: 0 };
let practiceQueue: Tech[] = [];
let lastFrame = performance.now();
let bannerUntil = 0;
/** 마지막으로 한판을 딴 시각 (잔심 보너스용) */
let lastIpponAt = -Infinity;
let ippons = 0;
let zanshins = 0;
let kiais = 0;

// [설명] 정식 판정: 심판 깃발 2개 이상(크게 들기 · 칼 속도 · 바른 부위 중 2개)이어야 한판 → 몬스터가 쓰러진다.
//   쉬운 판정: 기술만 맞으면 쓰러진다 (깃발은 점수만 바꿈).
let strict = (() => {
  try {
    return localStorage.getItem('airband.kendo.strict') !== '0';
  } catch {
    return true;
  }
})();
// [설명] 쉬운 모드(기본): 머리 = 세로로 내려베기, 허리 = 가로로 베기. 기술 두 개만, 깃발 판정 없음.
//   정식 검도 모드: 머리 · 손목 · 허리 · 찌름 + 심판 깃발.
let simple = (() => {
  try {
    return localStorage.getItem('airband.kendo.simple') !== '0';
  } catch {
    return true;
  }
})();
const stages = () => (simple ? SIMPLE_STAGE : FULL_STAGE);
const DEBUG = new URLSearchParams(location.search).has('debug');

// ---------------------------------------------------------------------------
// 기합 (마이크, 선택): 칠 때 "머리!" 하고 소리치면 기검체 일치(氣劍體一致) 보너스
// ---------------------------------------------------------------------------
// [설명] 마이크 소리 크기(RMS)를 매 프레임 재서, 평소 소음보다 크게 튀면 "소리친 순간"으로 기억한다.
//   소리는 저장하거나 보내지 않는다. 칠 때 ±0.6초 안에 소리쳤으면 기합으로 본다.
const kiai = {
  on: false,
  analyser: null as AnalyserNode | null,
  buf: new Float32Array(1024),
  floor: 0.01,
  loudAt: -Infinity,
  level: 0,
  async start(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } });
    const src = ac.createMediaStreamSource(stream);
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.on = true;
  },
  poll(now: number): void {
    if (!this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    this.level = rms;
    if (rms > Math.max(0.06, this.floor * 5)) this.loudAt = now;
    else this.floor = this.floor * 0.98 + rms * 0.02; // 조용할 때만 평소 소음을 따라감
  },
  shouted(t: number): boolean {
    return this.on && Math.abs(t - this.loudAt) < 600;
  },
};

const canvas = $<HTMLCanvasElement>('world');
let scene: KendoScene | null = null;
try {
  if (webglOk()) scene = new KendoScene(canvas);
} catch (err) {
  console.warn('3D를 못 띄움', err);
}
if (!scene) {
  $('nogl').hidden = false;
}

const conn = new AirBandConnection();
const detector = new SwingDetector();
detector.simple = simple;

// ---------------------------------------------------------------------------
// 소리 (합성: 휙 · 탁 · 쿵)
// ---------------------------------------------------------------------------
const ac = new AudioContext({ latencyHint: 'interactive' });
const master = ac.createGain();
master.gain.value = 0.8;
master.connect(ac.destination);
const noiseBuf = (() => {
  const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
})();
function noise(dur: number, f0: number, f1: number, gain: number, q = 1.2): void {
  const t = ac.currentTime;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = q;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
}
function tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', at = 0): void {
  const t = ac.currentTime + at;
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}
const sfx = {
  whoosh: (p: number) => noise(0.22, 600, 3200, 0.25 + 0.35 * p, 0.8),
  hit: () => {
    noise(0.09, 2500, 1200, 0.9, 0.7);
    tone(140, 0.18, 0.5, 'triangle');
  },
  kill: () => [660, 880, 1320].forEach((f, i) => tone(f, 0.16, 0.18, 'square', i * 0.06)),
  wrong: () => tone(110, 0.25, 0.35, 'sawtooth'),
  hurt: () => {
    tone(70, 0.4, 0.8, 'sine');
    noise(0.3, 400, 100, 0.5);
  },
  clear: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 0.2, 'triangle', i * 0.12)),
};

// ---------------------------------------------------------------------------
// 게임 진행
// ---------------------------------------------------------------------------
function startGame(): void {
  void ac.resume();
  mode = 'play';
  monsters = [];
  stage = 0;
  hp = MAX_HP;
  score = 0;
  combo = 0;
  maxCombo = 0;
  for (const k of Object.keys(techCount) as Tech[]) techCount[k] = 0;
  ippons = zanshins = kiais = 0;
  beginStage(0);
  showScreen();
}

function beginStage(n: number): void {
  stage = n;
  spawned = 0;
  bossSpawned = false;
  nextSpawnAt = performance.now() + 2200;
  const st = stages()[n];
  const newTech = simple ? (n === 0 ? '머리 = 세로로 내려베기' : n === 1 ? '새 기술: 허리 = 가로로 베기' : '') : n === 0 ? '기본: 머리치기' : n === 1 ? '새 기술: 손목' : n === 2 ? '새 기술: 허리' : n === 3 ? '새 기술: 찌름' : '';
  banner(`${n + 1}단계`, [newTech, st.boss ? '끝에 대장 등장!' : ''].filter(Boolean).join(' · '));
}

function startPractice(): void {
  void ac.resume();
  mode = 'practice';
  monsters = [];
  practiceQueue = simple ? ['men', 'do'] : ['men', 'kote', 'do', 'tsuki'];
  combo = 0;
  banner('기술 연습', '몬스터가 칠 거리(초록 고리)에서 기다립니다. 표지판의 기술을 쓰세요');
  spawnPractice();
  showScreen();
}

function spawnPractice(): void {
  const tech = practiceQueue[0];
  if (!tech) {
    banner('연습 끝!', '이제 게임 시작으로 도전하세요');
    setTimeout(() => {
      if (mode === 'practice') toMenu();
    }, 2200);
    return;
  }
  monsters.push(makeMonster(tech === 'tsuki' ? 'ghost' : 'slime', [tech], 1.6, 0, true));
  showGuide(tech);
}

function makeMonster(kind: MonsterKind, seq: Tech[], speed: number, x: number, waits = false): Monster {
  return { id: nextId++, kind, seq: [...seq], total: seq.length, dist: SPAWN_DIST, x, inRange: false, flinchAt: -Infinity, speed, waits };
}

function spawnNext(now: number): void {
  const st = stages()[stage];
  if (spawned < st.count) {
    if (now < nextSpawnAt) return;
    const tech = st.techs[Math.floor(Math.random() * st.techs.length)];
    const kind: MonsterKind = tech === 'tsuki' ? 'ghost' : Math.random() < 0.5 ? 'slime' : 'oni';
    const x = [-0.9, 0, 0.9][Math.floor(Math.random() * 3)];
    monsters.push(makeMonster(kind, [tech], st.speed * (0.9 + Math.random() * 0.2), x));
    spawned++;
    nextSpawnAt = now + st.every * 1000 * (0.75 + Math.random() * 0.5);
    return;
  }
  if (st.boss && !bossSpawned && monsters.length === 0) {
    bossSpawned = true;
    // 대장 = 연속 기술(連續技): 실제 검도의 2단 기술을 이어 붙인다
    const combos = BOSS_COMBOS.filter((c) => c.every((t) => st.techs.includes(t)));
    const seq: Tech[] = [];
    while (seq.length < st.boss) seq.push(...combos[Math.floor(Math.random() * combos.length)]);
    seq.length = st.boss;
    monsters.push(makeMonster('boss', seq, st.speed * 0.55, 0));
    banner('대장 등장!', '연속 기술 — 표지판 순서대로 이어 치세요 (예: 손목-머리)');
    return;
  }
  if (monsters.length === 0) {
    // 단계 끝
    sfx.clear();
    if (stage + 1 >= STAGES) return finish(true);
    beginStage(stage + 1);
  }
}

/** 기술 쓰기: 칠 거리 안에서 가장 가까운 몬스터에게 */
function strike(tech: Tech, power = 0.7, source: 'stick' | 'key' | 'touch' = 'key', quality?: Quality): void {
  void ac.resume();
  scene?.slash(tech, power);
  sfx.whoosh(power);
  flashTech(tech, source);
  techCount[tech]++;
  if (mode !== 'play' && mode !== 'practice') return;
  const target = monsters.filter((m) => m.dist <= RANGE_FAR && m.dist >= RANGE_NEAR * 0.6).sort((a, b) => a.dist - b.dist)[0];
  if (!target) {
    const near = monsters.slice().sort((a, b) => a.dist - b.dist)[0];
    if (near) popText(near, '아직 멀어요', '#94a3b8');
    return;
  }
  const want = target.seq[0];
  if (want !== tech) {
    combo = 0;
    sfx.wrong();
    popText(target, `✗ ${TECH_INFO[want].name}!`, '#fbbf24');
    hint(`${TECH_INFO[tech].name}이 아니라 <b style="color:${TECH_INFO[want].color}">${TECH_INFO[want].name}</b> — ${simple && (want === 'men' || want === 'do') ? SIMPLE_INFO[want].how : TECH_INFO[want].how}`);
    return;
  }
  // 심판 깃발: 스틱이면 품질 3가지, 키보드 · 터치는 2개(한판)로 친다. 기합을 넣었으면 기검체 일치
  const q = quality ?? { lift: true, speed: true, target: true };
  const flags = quality ? Number(q.lift) + Number(q.speed) + Number(q.target) : 2;
  const shout = kiai.shouted(performance.now());
  showFlags(flags, q, !!quality, shout);
  if (strict && quality && flags < 2) {
    // 유효 부족: 부위는 맞았지만 격자가 약하다 → 몬스터가 밀려나기만 한다
    sfx.hit();
    target.flinchAt = performance.now();
    target.dist = Math.min(SPAWN_DIST, target.dist + 1.1);
    popText(target, '유효 부족', '#cbd5e1');
    hint(missingTip(tech, q));
    return;
  }
  sfx.hit();
  if (shout) kiais++;
  target.seq.shift();
  target.flinchAt = performance.now();
  if (target.seq.length) {
    // 대장: 맞으면 조금 밀려남
    target.dist = Math.min(SPAWN_DIST, target.dist + 1.6);
    popText(target, `${TECH_INFO[tech].hanja}!`, TECH_INFO[tech].color);
    combo++;
    return;
  }
  // 쓰러뜨림: 좋은 거리일수록 점수 ↑, 콤보 보너스
  const timing = Math.max(0.5, 1 - Math.abs(target.dist - SWEET) / 3);
  const bonus = (flags >= 3 ? 1.5 : 1) * (shout ? 1.3 : 1);
  const pts = Math.round((target.kind === 'boss' ? 1000 : 100) * timing * (1 + combo * 0.1) * bonus);
  ippons++;
  lastIpponAt = performance.now();
  combo++;
  maxCombo = Math.max(maxCombo, combo);
  score += pts;
  scene?.burst(target, tech);
  sfx.kill();
  popText(target, `${shout ? '기검체 일치! ' : ''}${TECH_INFO[tech].name} 한판! +${pts}`, TECH_INFO[tech].color);
  monsters = monsters.filter((m) => m !== target);
  if (mode === 'practice') {
    practiceQueue.shift();
    setTimeout(() => mode === 'practice' && spawnPractice(), 700);
  }
}

/** 심판 3명의 깃발 (2개 이상 = 한판) */
function showFlags(n: number, q: Quality, sensor: boolean, shout: boolean): void {
  const el = $('flags');
  const lab = (ok: boolean, text: string) => `<span class="${ok ? 'ok' : ''}">${ok ? '✓' : '✗'} ${text}</span>`;
  el.innerHTML =
    `<div class="fl">${[0, 1, 2].map((i) => `<i class="${i < n ? 'up' : ''}" style="--d:${i * 70}ms"></i>`).join('')}</div>` +
    `<b>${n >= 3 ? '완벽한 한판!' : n >= 2 ? '한판!' : '유효 부족'}</b>` +
    (sensor ? `<small>${lab(q.lift, '크게 들기')}${lab(q.speed, '칼 속도')}${lab(q.target, '바른 부위')}${kiai.on ? lab(shout, '기합') : ''}</small>` : '');
  el.className = '';
  void el.offsetWidth;
  el.className = `on f${n}`;
}

function missingTip(tech: Tech, q: Quality): string {
  const t = TECH_INFO[tech];
  if (!q.lift) return `<b>${t.name}</b>: 치기 전에 칼끝을 더 크게 들어 보세요 (振りかぶり)`;
  if (!q.speed) return `<b>${t.name}</b>: 더 빠르고 힘 있게 — 손목을 짜듯이 "탁!" 끊어 치기`;
  if (simple && (tech === 'men' || tech === 'do')) return `<b>${t.name}</b>: ${SIMPLE_INFO[tech].how}`;
  return `<b>${t.name}</b>: 칼끝이 ${tech === 'men' ? '상대 머리 높이' : tech === 'kote' ? '손목 높이(조금 아래)' : tech === 'do' ? '옆 아래 허리' : '목(정면)'}에서 멈추게`;
}

// 잔심(殘心): 친 뒤 바로 중단세로 돌아와 겨누면 보너스
detector.onZanshin = () => {
  if (performance.now() - lastIpponAt > 1800 || (mode !== 'play' && mode !== 'practice')) return;
  lastIpponAt = -Infinity;
  zanshins++;
  score += 50;
  const el = $('zanshin');
  el.className = '';
  void el.offsetWidth;
  el.className = 'on';
};

function hurt(m: Monster): void {
  hp--;
  combo = 0;
  sfx.hurt();
  scene?.shake();
  const f = $('hurt');
  f.classList.remove('on');
  void f.offsetWidth;
  f.classList.add('on');
  monsters = monsters.filter((x) => x !== m);
  if (hp <= 0) finish(false);
}

function finish(win: boolean): void {
  mode = 'result';
  monsters = [];
  let best = 0;
  try {
    best = Number(localStorage.getItem('airband.kendo.best') ?? 0);
    if (score > best) localStorage.setItem('airband.kendo.best', String(score));
  } catch {
    // 저장 불가
  }
  const rank = !win ? (stage >= 2 ? 'B' : 'C') : hp >= 4 ? 'S' : hp >= 2 ? 'A' : 'B';
  $('res-title').textContent = win ? '🏆 모든 몬스터를 물리쳤다!' : `💥 ${stage + 1}단계에서 쓰러졌다`;
  $('res-rank').textContent = rank;
  $('res-score').textContent = score.toLocaleString('ko-KR');
  $('res-best').textContent = score > best ? '🎉 최고 기록!' : `최고 ${best.toLocaleString('ko-KR')}`;
  $('res-combo').textContent = String(maxCombo);
  $('res-techs').innerHTML = (Object.keys(techCount) as Tech[])
    .map((t) => `<span style="--c:${TECH_INFO[t].color}">${TECH_INFO[t].name} <b>${techCount[t]}</b></span>`)
    .join('') + `<span style="--c:#f8fafc">한판 <b>${ippons}</b></span><span style="--c:#4ade80">잔심 <b>${zanshins}</b></span>${kiai.on ? `<span style="--c:#fbbf24">기합 <b>${kiais}</b></span>` : ''}`;
  showScreen();
}

function toMenu(): void {
  mode = 'menu';
  monsters = [];
  showScreen();
}

// ---------------------------------------------------------------------------
// 매 프레임
// ---------------------------------------------------------------------------
function frame(now: number): void {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (mode === 'play' || mode === 'practice') {
    if (mode === 'play') spawnNext(now);
    for (const m of [...monsters]) {
      const stopAt = m.waits ? SWEET : -Infinity;
      if (m.dist > stopAt) m.dist = Math.max(stopAt, m.dist - m.speed * dt);
      m.inRange = m.dist <= RANGE_FAR && m.dist >= RANGE_NEAR * 0.6;
      if (m.dist < ATTACK_DIST && mode === 'play') hurt(m);
    }
  }
  kiai.poll(now);
  scene?.sync(monsters);
  renderHud(now);
  const post = $('posture');
  post.hidden = !stickConnected() || (mode !== 'play' && mode !== 'practice');
  post.className = detector.chudan ? 'ok' : '';
  post.textContent = detector.chudan ? '중단세 ✓' : '중단세로 겨누기';
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// 화면 (HUD · 글자 · 안내)
// ---------------------------------------------------------------------------
function showScreen(): void {
  $('menu').hidden = mode !== 'menu';
  $('result').hidden = mode !== 'result';
  $('hud').hidden = mode !== 'play' && mode !== 'practice';
  document.body.classList.toggle('playing', mode === 'play' || mode === 'practice');
}

function renderHud(now: number): void {
  if (mode !== 'play' && mode !== 'practice') return;
  $('hud-score').textContent = score.toLocaleString('ko-KR');
  $('hud-combo').textContent = combo >= 2 ? `${combo} 콤보` : '';
  $('hud-hp').textContent = mode === 'practice' ? '연습' : '❤'.repeat(Math.max(0, hp)) + '♡'.repeat(Math.max(0, MAX_HP - hp));
  $('hud-stage').textContent = mode === 'practice' ? '기술 연습' : `${stage + 1} / ${STAGES}단계`;
  $('banner').hidden = now > bannerUntil;
  // 칠 거리 안 몬스터가 있으면 "지금!"
  const ready = monsters.find((m) => m.inRange);
  const now_ = $('now');
  now_.hidden = !ready;
  if (ready) {
    const t = TECH_INFO[ready.seq[0]];
    now_.innerHTML = `지금! <b style="color:${t.color}">${t.arrow} ${t.name}</b>`;
  }
}

function banner(title: string, sub: string): void {
  $('banner').innerHTML = `<b>${title}</b>${sub ? `<small>${sub}</small>` : ''}`;
  $('banner').hidden = false;
  bannerUntil = performance.now() + 2600;
}

function hint(html: string): void {
  const el = $('hint');
  el.innerHTML = html;
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
}

/** 몬스터 위에 떠오르는 글자 */
function popText(m: { x: number; dist: number }, text: string, color: string): void {
  const p = scene?.screenOf(m) ?? { x: window.innerWidth / 2, y: window.innerHeight / 3 };
  const el = document.createElement('div');
  el.className = 'pop';
  el.textContent = text;
  el.style.color = color;
  const r = canvas.getBoundingClientRect();
  el.style.left = `${p.x + r.left}px`;
  el.style.top = `${p.y + r.top}px`;
  document.body.append(el);
  setTimeout(() => el.remove(), 900);
}

/** 쓴 기술 크게 (화면 가운데 아래) */
function flashTech(tech: Tech, source: string): void {
  const el = $('tech');
  const t = TECH_INFO[tech];
  el.innerHTML = `<span style="color:${t.color}">${t.hanja}</span><small>${t.name}${source === 'stick' ? ' 🥢' : ''}</small>`;
  el.classList.remove('on');
  void el.offsetWidth;
  el.classList.add('on');
}

/** 기술 안내 카드에서 그 기술 강조 */
function showGuide(tech: Tech | null): void {
  for (const c of document.querySelectorAll<HTMLElement>('.guide [data-tech]')) c.classList.toggle('want', c.dataset.tech === tech);
}

/** 쉬운 모드 설명 · 키 */
const SIMPLE_INFO = {
  men: { how: '스틱을 세로로 곧게 위 → 아래로 휘두르기', key: '↑ ↓ 또는 W S', arrow: '⬇' },
  do: { how: '스틱을 가로로 옆으로 베기 (왼쪽 · 오른쪽 아무 쪽이나)', key: '← → 또는 A D', arrow: '↔' },
};

function buildGuide(): void {
  const g = $('guide');
  g.innerHTML = ((simple ? ['men', 'do'] : Object.keys(TECH_INFO)) as Tech[])
    .map((t) => {
      const i = simple ? { ...TECH_INFO[t], ...SIMPLE_INFO[t as 'men' | 'do'] } : TECH_INFO[t];
      return `<button data-tech="${t}" style="--c:${i.color}"><b>${i.arrow} ${i.name} <i>${i.hanja}</i></b><small>${i.how}</small><kbd>${i.key}</kbd></button>`;
    })
    .join('');
  // 안내 카드를 눌러도 그 기술 (터치 화면용)
  for (const b of g.querySelectorAll<HTMLButtonElement>('button')) b.addEventListener('click', () => strike(b.dataset.tech as Tech, 0.7, 'touch'));
}

// ---------------------------------------------------------------------------
// 입력: 스틱 · 키보드 · 밀기
// ---------------------------------------------------------------------------
detector.onSwing = (s: Swing) => {
  if (mode === 'menu' || mode === 'result') {
    if (DEBUG) $('dbg').textContent = `${s.tech} 들기 ${s.info.lift.toFixed(0)}° 끝(${s.info.endH.toFixed(0)},${s.info.endE.toFixed(0)}) 속도 ${s.info.rate.toFixed(0)}°/s`;
    flashTech(s.tech, 'stick');
    scene?.slash(s.tech, s.power);
    sfx.whoosh(s.power);
    return;
  }
  strike(s.tech, s.power, 'stick', simple ? undefined : s.quality);
  if (DEBUG) {
    const i = s.info;
    $('dbg').textContent = `${s.tech} 들기 ${i.lift.toFixed(0)}° 내림 ${i.de.toFixed(0)}° 좌우 ${i.dh.toFixed(0)}° 끝(${i.endH.toFixed(0)},${i.endE.toFixed(0)}) 속도 ${i.rate.toFixed(0)}°/s ${i.g.toFixed(2)}g`;
  }
};

conn.onMotion = (m) => {
  if ((m.hand ?? 0) !== 0) return; // 죽도는 하나 (스틱이 두 개면 첫 스틱)
  scene?.setAim(m.headingDeg, m.elevationDeg);
  detector.motion({ t: m.receivedAt, h: m.headingDeg, e: m.elevationDeg, g: m.accelG });
};
conn.onHit = (e) => {
  if (e.hand !== 0 || e.cls === 1) return; // 킥(버튼 2)은 무시
  detector.hit(e.receivedAt);
};
conn.onState = (s) => {
  if (s === 'connected') {
    void conn.send(CMD.drum); // 휘두름 끝을 타격 패킷으로 받는다
    void conn.send(CMD.motionOn);
    detector.reset();
  }
  $('stick-state').innerHTML = stickConnected() || s === 'connected' ? '🟢 죽도(스틱) 연결됨 — 휘둘러 보세요' : '스틱 없이도 OK — 키보드 · 화면 밀기';
};
$('connect').addEventListener('click', async () => {
  void ac.resume();
  if (stickConnected()) return conn.disconnect();
  try {
    await conn.connect();
  } catch (err) {
    console.warn('BLE 연결 실패', err);
  }
});
$('phone').addEventListener('click', () => {
  const started = conn.isPhone ? (conn.disconnect(), Promise.resolve()) : conn.connectPhone();
  void ac.resume();
  started.catch((err) => console.warn('폰 센서 시작 실패', err));
});
attachStick(conn, { kind: 'sword', zones: false });

const KEY_TECH: Record<string, Tech> = { arrowup: 'men', w: 'men', arrowdown: 'kote', s: 'kote', arrowleft: 'do', arrowright: 'do', a: 'do', d: 'do', ' ': 'tsuki' };
window.addEventListener('keydown', (ev) => {
  if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const k = ev.key.toLowerCase();
  let tech: Tech | undefined = KEY_TECH[k];
  if (simple && tech === 'kote') tech = 'men';
  if (simple && tech === 'tsuki') tech = undefined;
  if (tech) {
    ev.preventDefault();
    strike(tech, 0.7, 'key');
    return;
  }
  if (k === 'enter' && (mode === 'menu' || mode === 'result')) startGame();
  if (k === 'escape' && (mode === 'play' || mode === 'practice')) toMenu();
  if (k === 'c') calibrate('center');
});

// 마우스 · 터치 밀기
let down: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (ev) => {
  down = { x: ev.clientX, y: ev.clientY, t: ev.timeStamp };
});
canvas.addEventListener('pointerup', (ev) => {
  if (!down) return;
  const dx = ev.clientX - down.x;
  const dy = ev.clientY - down.y;
  down = null;
  const len = Math.hypot(dx, dy);
  if (simple) {
    if (len < 25) return;
    return strike(Math.abs(dx) > Math.abs(dy) ? 'do' : 'men', 0.7, 'touch');
  }
  if (len < 25) return strike('tsuki', 0.6, 'touch');
  if (Math.abs(dx) > Math.abs(dy) * 1.2) return strike('do', 0.7, 'touch');
  if (dy > 0) return strike(Math.abs(dx) > dy * 0.45 ? 'kote' : 'men', 0.7, 'touch');
  strike('men', 0.6, 'touch');
});

function renderOpts(): void {
  $('opt-simple').textContent = simple ? '🟢 쉬운 모드 — 머리(세로) · 허리(가로)만' : '🥋 정식 검도 — 머리 · 손목 · 허리 · 찌름';
  $('opt-strict').hidden = simple;
  $('rules-simple').hidden = !simple;
  $('rules-full').hidden = simple;
  $('opt-strict').textContent = strict ? '⚖️ 판정: 정식 (깃발 2개 = 한판)' : '⚖️ 판정: 쉬움 (기술만 맞으면)';
  $('opt-kiai').textContent = kiai.on ? '🎤 기합 켜짐 — 칠 때 "머리!"' : '🎤 기합 켜기 (마이크)';
}
$('opt-simple').addEventListener('click', () => {
  simple = !simple;
  detector.simple = simple;
  try {
    localStorage.setItem('airband.kendo.simple', simple ? '1' : '0');
  } catch {
    // 저장 불가
  }
  buildGuide();
  renderOpts();
});
$('opt-strict').addEventListener('click', () => {
  strict = !strict;
  try {
    localStorage.setItem('airband.kendo.strict', strict ? '1' : '0');
  } catch {
    // 저장 불가
  }
  renderOpts();
});
$('opt-kiai').addEventListener('click', async () => {
  if (kiai.on) return;
  try {
    await ac.resume();
    await kiai.start();
  } catch (err) {
    $('opt-kiai').textContent = '🎤 마이크를 쓸 수 없어요';
    console.warn('마이크', err);
    return;
  }
  renderOpts();
});
renderOpts();
if (DEBUG) $('dbg').hidden = false;

$('start').addEventListener('click', startGame);
$('practice').addEventListener('click', startPractice);
$('res-retry').addEventListener('click', startGame);
$('res-menu').addEventListener('click', toMenu);
$('quit').addEventListener('click', toMenu);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') toMenu();
});

buildGuide();
showScreen();
try {
  const best = Number(localStorage.getItem('airband.kendo.best') ?? 0);
  if (best) $('menu-best').textContent = `최고 기록 ${best.toLocaleString('ko-KR')}`;
} catch {
  // 저장 불가
}
requestAnimationFrame(frame);
// 시험 · 디버그용
(window as unknown as { __kendo: unknown }).__kendo = { strike, near: () => monsters.forEach((m) => (m.dist = SWEET)), state: () => ({ mode, stage, hp, score, combo, monsters: monsters.map((m) => ({ d: m.dist, seq: m.seq })) }) };
