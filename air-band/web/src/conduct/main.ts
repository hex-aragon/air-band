// 지휘 화면 진입점: 따라하기 연습 · 실전 지휘
//
// [한눈에 보기]
//
//   보드 / 폰 ─(지휘 모드 'k')─▶ 박 이벤트(mode 1, velocity = 박 크기) ─▶ ictus()
//            └─ 모션 25Hz ─▶ 겨눈 방향 → 파트 강조 (왼쪽 현악 · 오른쪽 관악/타악), 화면의 지휘봉
//   센서가 없으면 스페이스바 / 화면 탭이 박이다 (마우스 위치 = 겨눈 방향).
//
//   따라하기 연습: 템포 고정(FixedTempo). 오케스트라 · 메트로놈 · 노란 공(4박 도형)이 먼저 가고 사용자가 따라 한다
//                → 박마다 "정확 / 빨라요 / 늦어요"와 2박(왼쪽) · 3박(오른쪽) 방향을 알려 주고, 끝나면 점수
//   실전 지휘   : 템포를 사용자가 정한다(TempoFollower). 준비 박 두 번 → 연주, 빨라지면 따라오고 멈추면 기다린다
//   두 모드 모두 아래에 악보가 흐르며 지금 음과 박 세기(1 2 3 4)를 보여 준다.
//
//   🎻 내 클래식 파일: 사용자가 고른 녹음(mp3 등)을 이 브라우저에만 저장하고(rec_store.ts) 박 · 박자 · 구간을 분석해(classical.ts)
//     녹음 자체를 지휘한다(rec_player.ts — 빠르기는 배속, 음 높이는 그대로). 아래 악보 자리에는 곡 전체 지도(timeline.ts),
//     구석에는 지금 박 번호가 빛나는 박자 그림(beatfig.ts), 위에는 "4마디 뒤 크게!" 같은 미리 알림, 끝나면 성적표(report.ts).
import { mountHeader, attachStick, calibrate } from '../ui/header';
mountHeader('conduct');

import { AirBandConnection, CMD, webBluetoothSupport, type HitEvent, type MotionEvent } from '../ble';
import { FixedTempo, TempoFollower, type Clock } from './follower';
import { ConductPlayer } from './player';
import { barOf, beatInBar, type Score } from './score';
import { SONGS } from './songs';
import { ScoreView } from './score_view';
import { Orchestra3D, webglOk } from './orchestra3d';
import { PATTERNS, bezier, drawBeatFigure, ACCENTS } from './beatfig';
import { FEAT_SR, analyzeRecording, extractFeatures, layout, phaseFor, type Features, type Layout, type Meter, type RecAnalysis } from './classical';
import { deleteRec, fileIdOf, listRecs, loadRec, saveRec, titleOfFile, updateRec, type RecData, type RecMeta } from './rec_store';
import { RecPlayer } from './rec_player';
import { Timeline } from './timeline';
import { buildReport, type RecIctus } from './report';
import type { Part } from './score';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Mode = 'practice' | 'live';
let score: Score = SONGS[0];
const conn = new AirBandConnection();
const player = new ConductPlayer();
let scoreView = new ScoreView(score);

/** 연습 모드 준비 박 (메트로놈만): 한 마디 + 못갖춘마디 앞 빈 박 → 준비 박이 늘 마디 첫 박에서 시작한다 */
const countIn = () => score.beatsPerBar + ((((score.beatsPerBar - score.anacrusis) % score.beatsPerBar) + score.beatsPerBar) % score.beatsPerBar);
/** 박 크기(도) → 셈여림 0~1. 4° 이하 = 아주 여리게, 40° 이상 = 아주 세게 */
const levelOf = (sizeDeg: number) => Math.max(0, Math.min(1, (sizeDeg - 4) / 36));
const DYN_LABELS: [number, string][] = [[0.2, 'pp'], [0.4, 'p'], [0.55, 'mp'], [0.7, 'mf'], [0.85, 'f'], [Infinity, 'ff']];
/** 겨눈 방향이 이 각도를 넘으면 그쪽 묶음 강조 */
const AIM_DEG = 15;
/** 판정 (ms): 이 안이면 "정확", 그다음 "좋아요", 넘으면 빨라요/늦어요 */
const JUDGE_PERFECT_MS = 70;
const JUDGE_GOOD_MS = 150;

const statusEl = $('status');
const connectBtn = $<HTMLButtonElement>('connect');
const recenterBtn = $<HTMLButtonElement>('recenter');
const messageEl = $('message');
const judgeEl = $('judge');
const canvas = $<HTMLCanvasElement>('hall');
/** 3D 오케스트라 (WebGL이 안 되면 null → 예전 2D 무대) */
let orch: Orchestra3D | null = null;
try {
  if (webglOk()) orch = new Orchestra3D($<HTMLCanvasElement>('hall3d'));
} catch (err) {
  console.warn('3D 오케스트라를 못 띄워서 2D로', err);
}
if (!orch) $('hall3d').hidden = true;
const ctx2d = canvas.getContext('2d')!;
const scoreCanvas = $<HTMLCanvasElement>('score');
const scoreCtx = scoreCanvas.getContext('2d')!;
const bpmInput = $<HTMLInputElement>('p-bpm');
const musicInput = $<HTMLInputElement>('p-music');
const guideInput = $<HTMLInputElement>('p-guide');

let mode: Mode = 'practice';
let follower = new TempoFollower(score.lengthBeats, score.bpm);
let fixed = new FixedTempo(score.lengthBeats, Number(bpmInput.value));
const clock = (): Clock => (rec ? recPlayer : mode === 'practice' ? fixed : follower);

// ---------------------------------------------------------------------------
// 내 클래식 파일 (녹음)
// ---------------------------------------------------------------------------
/** 지금 고른 녹음 (null이면 내장 곡) */
let rec: { meta: RecMeta; data: RecData; L: Layout; tl: Timeline } | null = null;
const recPlayer = new RecPlayer(player.ctx);
let recIctus: RecIctus[] = [];
let lastIctusT = -Infinity;
let recList: RecMeta[] = [];
/** 녹음용 무대: 현악 4 · 관악 2 · 팀파니 (박마다 · 셀 때 연주하는 모습만, 소리는 녹음) */
const REC_PARTS: Part[] = [
  { id: 'vn', name: '바이올린', instrument: 'violin', group: 'strings', gain: 1 },
  { id: 'va', name: '비올라', instrument: 'string_ensemble_1', group: 'strings', gain: 1 },
  { id: 'vc', name: '첼로', instrument: 'cello', group: 'strings', gain: 1 },
  { id: 'cb', name: '베이스', instrument: 'contrabass', group: 'strings', gain: 1 },
  { id: 'hn', name: '호른', instrument: 'french_horn', group: 'winds', gain: 1 },
  { id: 'ob', name: '오보에', instrument: 'oboe', group: 'winds', gain: 1 },
  { id: 'tp', name: '팀파니', instrument: 'timpani', group: 'winds', gain: 1 },
];
const recLastPlayed = new Map<string, number>();
recPlayer.onBeat = (k, when) => {
  if (!rec) return;
  const loud = rec.L.beatLoud[k] ?? 0.5;
  for (const id of ['vn', 'va', 'vc', 'cb']) recLastPlayed.set(id, when);
  if (loud > 0.5) {
    recLastPlayed.set('hn', when);
    recLastPlayed.set('ob', when);
  }
  if (loud > 0.7 && beatInBar(score, k) === 0) recLastPlayed.set('tp', when);
};

let loaded = false;
let level = 0.5;
let aim = { h: 0, e: 0 };
let aimAt = -Infinity;
const trail: { x: number; y: number; t: number }[] = [];
let pulseAt = -Infinity;
let minOffset = Infinity; // 보드 시각 → 페이지 시각 (가장 작은 지연 = 실제 지연에 가장 가까움)
let warnedDrum = false;
let judgeAt = -Infinity;
let beatCount = 0;

/** 연습 기록 */
interface PracticeStats {
  judged: Set<number>;
  errs: number[];
  good: number;
  dirChecks: number;
  dirOk: number;
  last: { k: number; h: number } | null;
}
const newStats = (): PracticeStats => ({ judged: new Set(), errs: [], good: 0, dirChecks: 0, dirOk: 0, last: null });
let stats = newStats();

const sensorAiming = () => performance.now() - aimAt < 800;

// ---------------------------------------------------------------------------
// 박 처리
// ---------------------------------------------------------------------------
/** perfT: performance.now() 기준 박 시각, sizeDeg: 박 크기 */
function ictus(perfT: number, sizeDeg: number): void {
  if (!loaded) return;
  void player.resume();
  const t = player.ctx.currentTime - (performance.now() - perfT) / 1000;
  level += 0.6 * (levelOf(sizeDeg) - level);
  player.setDynamics(level);
  recPlayer.setDynamics(level);
  player.setBalance(aim.h > AIM_DEG ? 1 : aim.h < -AIM_DEG ? -1 : 0);
  pulseAt = performance.now();
  orch?.ictus(Math.min(1, sizeDeg / 40)); // 단원 끄덕임 · 조명 번쩍 (기다리는 중이면 준비 박 → 악기 듦)
  beatCount++;
  $('beats').textContent = String(beatCount);

  if (rec) {
    const myBpm = t - lastIctusT >= 0.24 && t - lastIctusT <= 1.5 ? 60 / (t - lastIctusT) : NaN;
    lastIctusT = t;
    if (mode === 'live') {
      const e = recPlayer.onIctus(t);
      if (e) recIctus.push({ k: e.k, errMs: e.errMs, level, myBpm: e.myBpm });
      renderMessage();
      return;
    }
    if (recPlayer.state === 'playing') judge(t, myBpm);
    else showJudge(`박! (${beatCount})`, '#93c5fd');
    return;
  }
  if (mode === 'live') {
    const wasWaiting = follower.state === 'waiting';
    follower.onIctus(t);
    if (wasWaiting && follower.state === 'playing') player.start(follower);
    renderMessage();
    return;
  }
  if (fixed.state === 'playing') judge(t);
  else showJudge(`박! (${beatCount})`, '#93c5fd'); // 시작 전에도 박이 잡히는지 보이게
}

/** 연습 모드: 가장 가까운 박과 비교해 빠름/늦음 · 방향을 알려 준다 */
function judge(t: number, myBpm = NaN): void {
  const ck = rec ? recPlayer : fixed;
  const b = ck.beatAt(t);
  if (!Number.isFinite(b)) return;
  const k = Math.round(b);
  if (k < (rec ? 0 : -countIn()) || k >= score.lengthBeats) return;
  const errMs = (b - k) * ck.spb * 1000;
  if (stats.judged.has(k)) return showJudge('한 박에 한 번만!', '#fbbf24');
  stats.judged.add(k);

  let text: string;
  let color: string;
  if (Math.abs(errMs) <= JUDGE_PERFECT_MS) [text, color] = ['정확!', '#4ade80'];
  else if (Math.abs(errMs) <= JUDGE_GOOD_MS) [text, color] = ['좋아요', '#86efac'];
  else [text, color] = [errMs < 0 ? `빨라요 ${Math.round(-errMs)}ms` : `늦어요 ${Math.round(errMs)}ms`, '#fb923c'];

  // 방향: 센서가 있을 때만. 4박: 2박은 1박보다 왼쪽(+), 3박은 오른쪽(-) / 3박: 2박은 오른쪽(-)
  const inBar = beatInBar(score, k);
  const want = DIRECTION[score.beatsPerBar]?.[inBar];
  if (want && sensorAiming() && stats.last && stats.last.k === k - 1) {
    const dh = aim.h - stats.last.h;
    const ok = want === 'left' ? dh > 4 : dh < -4;
    if (k >= 0) {
      stats.dirChecks++;
      if (ok) stats.dirOk++;
    }
    if (!ok) [text, color] = [`${inBar + 1}박은 ${want === 'left' ? '왼쪽으로 ←' : '오른쪽으로 →'}`, '#fbbf24'];
  }
  stats.last = { k, h: aim.h };
  if (k >= 0) {
    stats.errs.push(errMs);
    if (Math.abs(errMs) <= JUDGE_GOOD_MS) stats.good++;
    if (rec) recIctus.push({ k, errMs, level, myBpm });
  }
  showJudge(text, color);
}

/** 박자별로 방향을 확인할 박: 마디 안 번호(0부터) → 직전 박보다 왼쪽/오른쪽 */
const DIRECTION: Record<number, Record<number, 'left' | 'right'>> = { 4: { 1: 'left', 2: 'right' }, 3: { 1: 'right' } };

function showJudge(text: string, color: string): void {
  judgeEl.textContent = text;
  judgeEl.style.color = color;
  judgeAt = performance.now();
}

// ---------------------------------------------------------------------------
// 센서
// ---------------------------------------------------------------------------
conn.onHit = (e: HitEvent) => {
  if (e.hand !== 0) return; // 지휘봉은 하나 — 스틱이 두 개 연결돼 있으면 첫(오른손) 스틱만
  if (e.mode !== 1) {
    // 지휘 모드를 모르는 예전 펌웨어 — 타격이 온다
    if (!warnedDrum) {
      warnedDrum = true;
      showMessage('보드 펌웨어가 예전 버전이라 지휘 박을 보내지 않습니다', '펌웨어를 새로 올리거나 스페이스바로 지휘해 보세요');
    }
    return;
  }
  minOffset = Math.min(minOffset, e.receivedAt - e.boardMs);
  ictus(e.boardMs + minOffset, e.velocity / 2);
};

conn.onMotion = (m: MotionEvent) => {
  if ((m.hand ?? 0) !== 0) return;
  aim = { h: m.headingDeg, e: m.elevationDeg };
  aimAt = m.receivedAt;
  motionLog.push({ t: m.receivedAt, h: m.headingDeg, e: m.elevationDeg });
  while (motionLog.length && m.receivedAt - motionLog[0].t > 2500) motionLog.shift();
  checkAxis();
};

// 축 진단: 박은 "지휘봉 끝의 위아래 움직임"으로 잡는다. 휘두르는데 좌우로만 크게 움직이고 위아래는 거의 그대로면
// 보드가 생각하는 지휘봉 끝 방향(축)이 실제와 다른 것 → 축 맞추기를 안내한다
const motionLog: { t: number; h: number; e: number }[] = [];
let axisHintAt = -Infinity;
function checkAxis(): void {
  if (motionLog.length < 30 || performance.now() - axisHintAt < 8000) return;
  const hs = motionLog.map((p) => p.h);
  const es = motionLog.map((p) => p.e);
  const hRange = Math.max(...hs) - Math.min(...hs);
  const eRange = Math.max(...es) - Math.min(...es);
  if (hRange > 30 && eRange < 8) {
    axisHintAt = performance.now();
    showJudge('위아래가 안 잡혀요 → 축 맞추기', '#fbbf24');
    showMessage(
      '지휘봉을 위아래로 휘두르는데 좌우로만 움직인다고 읽히고 있습니다',
      '지휘봉 끝을 천장으로 세우고 가만히 든 채 <b>축 맞추기(A)</b> → 정면으로 겨누고 <b>정면 맞추기(C)</b>. 한 번 하면 보드에 저장됩니다',
    );
  }
}

const axisBtn = $<HTMLButtonElement>('axis');
function calibrateAxis(): void {
  calibrate('axis'); // 위 메뉴의 맞추기 안내 (ui/header.ts)
}
axisBtn.addEventListener('click', calibrateAxis);
conn.onAxis = (r) => {
  const [x, y, z] = r.axis.map((v) => v.toFixed(2));
  if (r.ok) {
    motionLog.length = 0;
    showJudge('축 저장됨', '#4ade80');
    showMessage(`축 저장됨 (${x}, ${y}, ${z})`, '이제 지휘봉을 정면(오케스트라 가운데)으로 겨누고 정면 맞추기(C)');
  } else showMessage('축 맞추기 실패', '지휘봉 끝을 천장으로 세우고 가만히 든 채 다시 눌러 주세요');
};

conn.onState = (s, detail) => {
  statusEl.dataset.state = s;
  statusEl.textContent = s === 'connected' ? `연결됨 · ${detail ?? ''}` : s === 'connecting' ? '연결 중…' : detail ? `연결 안 됨 · ${detail}` : '연결 안 됨';
  connectBtn.textContent = s === 'connected' ? '연결 끊기' : s === 'connecting' ? '연결 중…' : '센서 연결';
  connectBtn.disabled = s === 'connecting';
  recenterBtn.disabled = s !== 'connected';
  axisBtn.disabled = s !== 'connected';
  if (s === 'connected') {
    void conn.send(CMD.conduct);
    void conn.send(CMD.motionOn);
    minOffset = Infinity;
    warnedDrum = false;
  }
  renderMessage();
};

connectBtn.addEventListener('click', async () => {
  void player.resume();
  if (statusEl.dataset.state === 'connected') return conn.disconnect();
  try {
    await conn.connect();
  } catch (err) {
    console.warn('BLE 연결 실패', err);
  }
});
$('phone').addEventListener('click', () => {
  const started = conn.isPhone ? (conn.disconnect(), Promise.resolve()) : conn.connectPhone();
  void player.resume();
  started.catch((err) => console.warn('폰 센서 시작 실패', err));
});
const recenter = () => calibrate('center');
recenterBtn.addEventListener('click', recenter);
attachStick(conn, { kind: 'baton', zones: false });

// ---------------------------------------------------------------------------
// 모드 · 시작 · 다시
// ---------------------------------------------------------------------------
function reset(): void {
  player.stop();
  recIctus = [];
  lastIctusT = -Infinity;
  hideReport();
  if (rec) {
    recPlayer.mode = mode === 'live' ? 'live' : 'fixed';
    recPlayer.speed = Number(speedSel.value) || 1;
    recPlayer.metronome = mode === 'practice' && clickInput.checked;
    recPlayer.reset();
    recPlayer.setMusic(mode === 'live' || musicInput.checked);
    recLastPlayed.clear();
    stats = newStats();
    renderMessage();
    return;
  }
  recPlayer.stop();
  player.rewind(mode === 'practice' ? countIn() : 0);
  follower = new TempoFollower(score.lengthBeats, score.bpm);
  fixed = new FixedTempo(score.lengthBeats, Number(bpmInput.value));
  stats = newStats();
  player.metronome = mode === 'practice';
  player.music = mode === 'live' || musicInput.checked;
  renderMessage();
}

function setMode(m: Mode): void {
  mode = m;
  $('mode-practice').setAttribute('aria-pressed', String(m === 'practice'));
  $('mode-live').setAttribute('aria-pressed', String(m === 'live'));
  $('practice').hidden = m !== 'practice';
  reset();
}
$('mode-practice').addEventListener('click', () => setMode('practice'));
$('mode-live').addEventListener('click', () => setMode('live'));

function startPractice(): void {
  if (!loaded || mode !== 'practice') return;
  void player.resume();
  reset();
  if (rec) {
    // 시작 마디 한 마디 앞부터 들려준다 (들어갈 준비)
    recPlayer.startFixed(player.ctx.currentTime, score.beatsPerBar);
    renderMessage();
    return;
  }
  fixed.start(player.ctx.currentTime, countIn());
  player.start(fixed);
  renderMessage();
}
$('p-start').addEventListener('click', startPractice);
bpmInput.addEventListener('input', () => {
  $('p-bpm-v').textContent = bpmInput.value;
  if (fixed.state !== 'playing') fixed = new FixedTempo(score.lengthBeats, Number(bpmInput.value));
});
musicInput.addEventListener('change', () => {
  player.music = mode === 'live' || musicInput.checked;
  recPlayer.setMusic(mode === 'live' || musicInput.checked);
});

$('restart').addEventListener('click', reset);

// 키보드 · 화면: 센서 없이도 지휘해 볼 수 있게
window.addEventListener('keydown', (ev) => {
  if (ev.repeat || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.target instanceof HTMLInputElement && ev.code !== 'Space') return;
  if (ev.code === 'Space') {
    ev.preventDefault();
    // 방금 누른 버튼(모드 · 처음부터)에 초점이 남아 있으면 스페이스가 그 버튼을 또 눌러 처음으로 돌아간다 → 초점을 뺀다
    if (document.activeElement instanceof HTMLButtonElement || document.activeElement instanceof HTMLSelectElement) document.activeElement.blur();
    ictus(ev.timeStamp, ev.shiftKey ? 40 : 18);
  } else if (ev.key === 'Enter') {
    if (ev.target instanceof HTMLButtonElement || ev.target instanceof HTMLSelectElement || ev.target instanceof HTMLElement && ev.target.tagName === 'SUMMARY') {
      // 초점이 버튼에 있으면 Enter가 그 버튼을 누른다 (모드 버튼이면 방금 시작한 연습이 처음으로) → 연습 시작만
      ev.preventDefault();
      (ev.target as HTMLElement).blur();
    }
    startPractice();
  }
  else if (ev.key === 'r' || ev.key === 'R') reset();
  else if (ev.key === 'c' || ev.key === 'C') recenter();
  else if (ev.key === 'a' || ev.key === 'A') calibrateAxis();
});
window.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space' && ev.target instanceof HTMLButtonElement) ev.preventDefault();
});
canvas.addEventListener('pointerdown', (ev) => ictus(ev.timeStamp, 18));
canvas.addEventListener('pointermove', (ev) => {
  if (sensorAiming()) return; // 센서 방향이 오고 있으면 그쪽 우선
  const r = canvas.getBoundingClientRect();
  aim = { h: ((r.width / 2 - (ev.clientX - r.left)) / r.width) * 90, e: ((r.height / 2 - (ev.clientY - r.top)) / r.height) * 60 };
});

// ---------------------------------------------------------------------------
// 안내 문구
// ---------------------------------------------------------------------------
function showMessage(main: string, sub = ''): void {
  messageEl.innerHTML = `${main}${sub ? `<small>${sub}</small>` : ''}`;
  messageEl.hidden = false;
}

const PATTERN_TEXT: Record<number, string> = {
  2: '1 아래 ↓ · 2 위로 ↗',
  3: '1 아래 ↓ · 2 오른쪽 → · 3 위 ↑',
  4: '1 아래 ↓ · 2 왼쪽 ← · 3 오른쪽 → · 4 위 ↑',
};
const lesson = () => `<div class="lesson"><b>지휘가 처음이라면</b> — 「${score.title}」: <b>${score.beatsPerBar}박</b> 지휘${score.beatUnit === 2 ? ' (2분음표가 한 박)' : ''}${score.anacrusis ? ' · 못갖춘마디로 시작' : ''}
  <ol>
    <li><b>센서는 처음 한 번:</b> 지휘봉 끝을 천장으로 세우고 <b>① 축 맞추기</b> → 정면으로 겨누고 <b>② 정면 맞추기</b>. 내려쳐서 위 <b>박</b> 숫자가 올라가면 준비 끝</li>
    <li><b>박 = 공 튀기기.</b> 손목을 툭 내렸다가 튀어 오르게 — 바닥을 찍는 순간이 박입니다</li>
    <li><b>${score.beatsPerBar}박 도형:</b> ${PATTERN_TEXT[score.beatsPerBar] ?? ''} — 노란 공을 따라 하세요</li>
    <li>"딸깍" ${countIn()}번(준비 박) 다음부터 음악이 나옵니다. 딸깍 · 공이 바닥에 닿을 때 같이 찍으세요</li>
    <li><b>크게</b> 휘두르면 세게, <b>작게</b>는 여리게. 아래 악보의 노란 음이 지금 연주되는 음입니다</li>
    <li>익숙해지면 <b>실전 지휘</b>: 오케스트라가 내 템포를 따라옵니다</li>
  </ol></div>`;

const recLesson = () => {
  if (!rec) return '';
  const a = rec.data.analysis;
  const m = a.meter;
  return `<div class="lesson"><b>박자 공부</b> — 「${esc(rec.meta.title)}」: <b>${m}박자</b> (${ACCENTS[m].join(' · ')}) · 대표 템포 약 ${Math.round(a.bpm)} BPM · ${rec.L.bars.length}마디 · 구간 ${rec.L.sections.length}개
  <ol>
    <li><b>1박은 늘 아래로 ↓</b> — 마디의 첫 박(강박). 오른쪽 작은 그림에서 지금 박 번호가 노랗게 빛납니다</li>
    <li><b>${m}박 도형:</b> ${PATTERN_TEXT[m] ?? ''}</li>
    <li><b>따라하기:</b> 녹음이 원래 빠르기로 나오고 딸깍이 박을 알려 줍니다. 딸깍에 맞춰 바닥을 찍으세요 (어려우면 빠르기 85% · 70%)</li>
    <li><b>아래 곡 지도:</b> 파랑 = 여리게(작게 지휘) · 초록 = 보통 · 주황 = 세게(크게) · ★ 절정 · rit. 느려짐. <b>지도를 누르면 그 마디부터</b></li>
    <li>박자가 이상하게 느껴지면 오른쪽 위 <b>⚙ 박자 고치기</b> (자동 추정이라 틀릴 수 있어요)</li>
    <li>익숙해지면 <b>실전 지휘</b>: 준비 박 두 번 → 녹음이 내 템포를 따라옵니다 (0.7 ~ 1.4배, 멈추면 기다림)</li>
  </ol></div>`;
};

function renderMessage(): void {
  if (!loaded) return;
  const connected = statusEl.dataset.state === 'connected';
  const how = connected ? '지휘봉으로' : '센서 없이도 스페이스바 / 화면 탭 = 박 (마우스 = 겨누기)';
  if (rec) {
    const st = recPlayer.state;
    if (st === 'done') {
      messageEl.hidden = true;
      return showReport();
    }
    if (st === 'playing') {
      if (mode === 'live' && recPlayer.prepCount >= 2 && !recIctus.length) return showMessage('하나 더! 다음 박에 녹음이 시작됩니다');
      messageEl.hidden = true;
      return;
    }
    if (st === 'holding') return showMessage('오케스트라가 기다리는 중', '다시 박을 주면 그 자리에서 이어서 연주합니다 · 📋 성적표로 지금까지 결과 보기');
    const from = recPlayer.startBeat > 0 ? ` · ${barOf(score, recPlayer.startBeat)}마디부터` : '';
    if (mode === 'practice') return showMessage(recLesson(), `▶ 연습 시작(Enter)${from} · ${how}`);
    return showMessage(
      recPlayer.prepCount === 0 ? `준비 박 두 번 → 세 번째 박에 녹음이 시작됩니다${from}` : '한 번 더! (두 박 간격이 템포가 됩니다)',
      `${how} · 크게 휘두르면 세게, 작게는 여리게 · 박을 멈추면 오케스트라도 기다립니다`,
    );
  }
  if (mode === 'practice') {
    if (fixed.state === 'waiting') return showMessage(lesson(), `▶ 연습 시작(Enter)을 누르세요 · ${how}`);
    if (fixed.state === 'playing') {
      messageEl.hidden = true;
      return;
    }
    const total = score.lengthBeats;
    const avgAbs = stats.errs.length ? stats.errs.reduce((a, b) => a + Math.abs(b), 0) / stats.errs.length : 0;
    const mean = stats.errs.length ? stats.errs.reduce((a, b) => a + b, 0) / stats.errs.length : 0;
    const tendency = Math.abs(mean) < 30 ? '박에 잘 맞춤' : mean < 0 ? `평균 ${Math.round(-mean)}ms 빠름` : `평균 ${Math.round(mean)}ms 늦음`;
    const dir = stats.dirChecks ? ` · 방향 ${Math.round((stats.dirOk / stats.dirChecks) * 100)}%` : '';
    const pct = Math.round((stats.good / total) * 100);
    const next = pct >= 70 ? '잘했어요! 템포를 올리거나 실전 지휘에 도전해 보세요' : '템포를 낮추거나 "음악 같이"를 끄고 메트로놈만으로 연습해 보세요';
    return showMessage(`박 맞춤 ${pct}% (${stats.good} / ${total}박) · 평균 오차 ${Math.round(avgAbs)}ms · ${tendency}${dir}`, `${next} · Enter로 다시`);
  }
  switch (follower.state) {
    case 'waiting':
      return showMessage(
        follower.prepCount === 0 ? '준비 박 두 번 → 세 번째 박에 연주가 시작됩니다' : '한 번 더! (두 박 간격이 템포가 됩니다)',
        `${how} · 크게 휘두르면 세게, 왼쪽을 겨누면 현악 · 오른쪽은 호른 · 팀파니가 커집니다`,
      );
    case 'playing':
      messageEl.hidden = true;
      return;
    case 'holding':
      return showMessage('오케스트라가 기다리는 중', '다시 박을 주면 이어서 연주합니다');
    case 'done': {
      const bpms = follower.log.slice(1).map((l) => l.bpm);
      const avg = bpms.reduce((a, b) => a + b, 0) / Math.max(1, bpms.length);
      const sd = Math.sqrt(bpms.reduce((a, b) => a + (b - avg) ** 2, 0) / Math.max(1, bpms.length));
      return showMessage(`끝! 평균 템포 ${avg.toFixed(0)} BPM · 템포 흔들림 ±${sd.toFixed(1)}`, `박 수 ${follower.log.length} · R 또는 "처음부터"로 다시`);
    }
  }
}

// ---------------------------------------------------------------------------
// 무대 그리기
// ---------------------------------------------------------------------------
interface Section {
  part: string;
  label: string;
  strings: boolean;
  /** 무대 위치 (0~1, 가로 · 세로) */
  x: number;
  y: number;
  r: number;
  hue: number;
}
// 관객석에서 본 무대: 왼쪽 현악, 오른쪽 관악 · 타악 · 피아노 (겨눈 방향 → 파트 강조와 같은 쪽)
const SEATS = {
  strings: [{ x: 0.24, y: 0.7 }, { x: 0.3, y: 0.42 }, { x: 0.44, y: 0.24 }, { x: 0.13, y: 0.46 }],
  winds: [{ x: 0.76, y: 0.7 }, { x: 0.7, y: 0.42 }, { x: 0.56, y: 0.24 }, { x: 0.87, y: 0.46 }],
};
const HUE: Record<string, number> = { violin: 28, cello: 16, string_ensemble_1: 38, contrabass: 8, french_horn: 48, timpani: 0, oboe: 160, acoustic_grand_piano: 210 };
function seatsFor(sc: Score): Section[] {
  const used = { strings: 0, winds: 0 };
  return sc.parts.map((p) => {
    const seat = SEATS[p.group][used[p.group]++ % 4];
    return { part: p.id, label: p.name, strings: p.group === 'strings', ...seat, r: 0.085, hue: HUE[p.instrument] ?? 200 };
  });
}
let sections = seatsFor(score);

function drawGuide(w: number, h: number, beat: number): void {
  const s = Math.min(w * 0.3, h * 0.42);
  const cx = w / 2;
  const cy = h * 0.42;
  const X = (p: { x: number }) => cx + p.x * s;
  const Y = (p: { y: number }) => cy + p.y * s;
  const { P, C, arrows } = PATTERNS[score.beatsPerBar] ?? PATTERNS[4];
  const n = P.length;

  // 도형 전체 (흐린 점선)
  ctx2d.setLineDash([6, 6]);
  ctx2d.strokeStyle = 'rgba(147, 197, 253, 0.35)';
  ctx2d.lineWidth = 2;
  ctx2d.beginPath();
  for (let i = 0; i < n; i++) {
    const a = P[i];
    const b = P[(i + 1) % n];
    ctx2d.moveTo(X(a), Y(a));
    ctx2d.quadraticCurveTo(X(C[i]), Y(C[i]), X(b), Y(b));
  }
  ctx2d.stroke();
  ctx2d.setLineDash([]);

  const playing = Number.isFinite(beat);
  const bi = playing ? Math.floor(beat) : 0;
  const j = beatInBar(score, bi);
  const f = playing ? beat - bi : 0;
  const next = (j + 1) % n;
  // 박 점: 다음에 찍을 곳은 크게 깜빡
  for (let i = 0; i < n; i++) {
    const isNext = playing && i === next;
    const r = isNext ? 16 + 4 * Math.sin(f * Math.PI) : 13;
    ctx2d.fillStyle = isNext ? 'rgba(250, 204, 21, 0.9)' : 'rgba(42, 47, 58, 0.9)';
    ctx2d.beginPath();
    ctx2d.arc(X(P[i]), Y(P[i]), r, 0, Math.PI * 2);
    ctx2d.fill();
    ctx2d.fillStyle = isNext ? '#111' : '#c7ccd6';
    ctx2d.font = '700 14px system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(String(i + 1), X(P[i]), Y(P[i]) + 5);
  }
  if (!playing) return;
  // 공: 박 점에서 빠르게 튀어 올라 꼭대기에서 느려졌다가 다음 박 점으로 빠르게 떨어진다
  const u = f + 0.15 * Math.sin(2 * Math.PI * f);
  const pos = bezier(P[j], C[j], P[next], Math.max(0, Math.min(1, u)));
  ctx2d.fillStyle = '#facc15';
  ctx2d.shadowColor = '#facc15';
  ctx2d.shadowBlur = 18;
  ctx2d.beginPath();
  ctx2d.arc(X(pos), Y(pos), 11, 0, Math.PI * 2);
  ctx2d.fill();
  ctx2d.shadowBlur = 0;
  ctx2d.fillStyle = '#fde68a';
  ctx2d.font = '700 18px system-ui, sans-serif';
  ctx2d.fillText(arrows[next], X(pos), Y(pos) - 20);
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  for (const [c, g] of [
    [canvas, ctx2d],
    [scoreCanvas, scoreCtx],
  ] as const) {
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}
new ResizeObserver(resize).observe(canvas);
new ResizeObserver(resize).observe(scoreCanvas);

let drawState = '';
function draw(): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const nowPerf = performance.now();
  const nowA = player.ctx.currentTime;
  const ck = clock();
  const beat = ck.beatAt(nowA);
  const guide = mode === 'practice' && guideInput.checked;
  ctx2d.clearRect(0, 0, w, h);
  const bias = aim.h > AIM_DEG ? 1 : aim.h < -AIM_DEG ? -1 : 0;
  if (orch) {
    // 3D 오케스트라: 내 템포 · 셈여림 · 겨눈 쪽에 맞춰 단원이 연주
    orch.update({ nowA, beat, spb: ck.spb, playing: ck.state === 'playing', state: ck.state, level, bias, lastPlayed: rec ? recLastPlayed : player.lastPlayed });
    if (guide) {
      // 지휘 도형 공이 잘 보이게 무대를 살짝 어둡게
      ctx2d.fillStyle = 'rgba(5, 6, 10, 0.45)';
      ctx2d.fillRect(0, 0, w, h);
    }
  } else drawFlatStage(w, h, nowA, guide, bias);

  if (guide && !rec) drawGuide(w, h, beat);
  else if (guide && rec && ck.state === 'playing') drawGuide(w, h, beat);
  // 박자 그림 (구석): 큰 도형 공이 없을 때
  if (!(guide && ck.state === 'playing') && (rec || mode === 'live')) {
    const size = Math.min(150, Math.max(96, w * 0.16));
    const playing = Number.isFinite(beat) && beat >= 0;
    const bi = playing ? Math.floor(beat) : 0;
    drawBeatFigure(ctx2d, w - size - 12, Math.min(h * 0.32, h - size - 90), size, score.beatsPerBar, playing ? beatInBar(score, bi) : -1, playing ? beat - bi : 0);
  }
  drawBaton(w, h, nowPerf, beat);
  if (rec) drawCue(beat);
  requestAnimationFrame(draw);
}

/** WebGL이 없을 때: 예전 2D 무대 (반원 바닥 + 파트 원) */
function drawFlatStage(w: number, h: number, nowA: number, guide: boolean, bias: number): void {
  // 무대 바닥 (반원)
  const cx = w / 2;
  const base = h * 0.98;
  const R = Math.min(w * 0.48, h * 0.95);
  const grad = ctx2d.createRadialGradient(cx, base, R * 0.1, cx, base, R);
  grad.addColorStop(0, '#1b1f29');
  grad.addColorStop(1, '#0c0e13');
  ctx2d.fillStyle = grad;
  ctx2d.beginPath();
  ctx2d.arc(cx, base, R, Math.PI, 0);
  ctx2d.fill();

  // 파트: 소리가 날 때 밝아지고, 강조된 묶음은 크게. 연습 공이 보일 때는 흐리게
  ctx2d.globalAlpha = guide ? 0.45 : 1;
  for (const s of sections) {
    const last = player.lastPlayed.get(s.part) ?? -Infinity;
    const active = Math.max(0, 1 - Math.max(0, nowA - last) / 0.5);
    const boost = s.strings ? 1 + 0.25 * bias : 1 - 0.25 * bias;
    const x = s.x * w;
    const y = h * 0.08 + s.y * h * 0.85;
    const r = s.r * Math.min(w, h * 1.4) * boost;
    ctx2d.fillStyle = `hsla(${s.hue}, 80%, ${30 + active * 32}%, ${0.35 + active * 0.55})`;
    ctx2d.beginPath();
    ctx2d.ellipse(x, y, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx2d.fill();
    ctx2d.fillStyle = '#e8eaef';
    ctx2d.font = '600 14px system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(s.label, x, y + 5);
  }
  ctx2d.globalAlpha = 1;
}

/** 내 지휘봉 · 준비 박 · 판정 · 숫자 · 악보 (2D, 3D 무대 위에 겹침) */
function drawBaton(w: number, h: number, nowPerf: number, beat: number): void {
  const cx = w / 2;
  const ck = clock();
  // 내 지휘봉 (겨눈 방향) + 꼬리
  const bx = cx - (aim.h / 90) * w * 0.9;
  const by = h * 0.5 - (aim.e / 60) * h * 0.8;
  trail.push({ x: bx, y: by, t: nowPerf });
  while (trail.length && nowPerf - trail[0].t > 600) trail.shift();
  ctx2d.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = 1 - (nowPerf - trail[i].t) / 600;
    ctx2d.strokeStyle = `rgba(147, 197, 253, ${a * 0.8})`;
    ctx2d.lineWidth = 2 + a * 4;
    ctx2d.beginPath();
    ctx2d.moveTo(trail[i - 1].x, trail[i - 1].y);
    ctx2d.lineTo(trail[i].x, trail[i].y);
    ctx2d.stroke();
  }
  const since = (nowPerf - pulseAt) / 400;
  if (since < 1) {
    ctx2d.strokeStyle = `rgba(147, 197, 253, ${1 - since})`;
    ctx2d.lineWidth = 3;
    ctx2d.beginPath();
    ctx2d.arc(bx, by, 10 + since * 50, 0, Math.PI * 2);
    ctx2d.stroke();
  }
  ctx2d.fillStyle = '#f8fafc';
  ctx2d.beginPath();
  ctx2d.arc(bx, by, 6, 0, Math.PI * 2);
  ctx2d.fill();

  // 연습 준비 박: 큰 숫자
  if (mode === 'practice' && fixed.state === 'playing' && beat < 0) {
    ctx2d.fillStyle = 'rgba(250, 204, 21, 0.9)';
    ctx2d.font = '800 64px system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(String(beatInBar(score, Math.floor(beat)) + 1), cx, h * 0.18 + 30);
    ctx2d.font = '600 16px system-ui, sans-serif';
    ctx2d.fillText('준비 박 — 딸깍에 맞춰 바닥을 찍어 보세요', cx, h * 0.18 + 56);
  }

  // 판정 글자 (0.7초 동안 흐려짐)
  judgeEl.style.opacity = String(Math.max(0, 1 - (nowPerf - judgeAt) / 700));

  // 숫자 · 악보
  const started = ck.state !== 'waiting';
  $('bpm').textContent = started ? (60 / ck.spb).toFixed(0) : mode === 'practice' ? bpmInput.value : '—';
  $('dyn').textContent = DYN_LABELS.find(([lim]) => level < lim)![1];
  $('elev').textContent = sensorAiming() ? `${aim.e >= 0 ? '+' : ''}${aim.e.toFixed(0)}°` : '—';
  const bars = barOf(score, score.lengthBeats - 0.01);
  $('bar').textContent = Number.isFinite(beat) && beat >= 0 ? `${Math.max(1, Math.min(bars, barOf(score, beat)))} / ${bars}` : `— / ${bars}`;
  $('progress').style.width = `${Number.isFinite(beat) ? Math.max(0, Math.min(1, beat / score.lengthBeats)) * 100 : 0}%`;
  if (rec) {
    const nowMs = ck.state === 'waiting' ? NaN : recPlayer.mediaAt(player.ctx.currentTime) * 1000;
    rec.tl.draw(scoreCtx, scoreCanvas.clientWidth, scoreCanvas.clientHeight, nowMs, rec.data.analysis.beats[Math.max(0, Math.floor(recPlayer.startBeat))] ?? 0);
    $('rate').textContent = ck.state === 'waiting' ? '—' : `×${recPlayer.playbackRate.toFixed(2)}`;
  } else scoreView.draw(scoreCtx, scoreCanvas.clientWidth, scoreCanvas.clientHeight, beat);

  const st = `${mode}:${ck.state}`;
  if (st !== drawState) {
    drawState = st;
    // 연습 설정은 연주 중에는 숨긴다 (지휘 도형을 가리지 않게)
    $('practice').hidden = mode !== 'practice' || ck.state === 'playing';
    $('rep-open').hidden = !rec;
    renderMessage();
  }
}

// ---------------------------------------------------------------------------
// 🎻 내 클래식 파일: 추가 · 고르기 · 박자 고치기 · 미리 알림 · 성적표
// ---------------------------------------------------------------------------
const recFile = $<HTMLInputElement>('rec-file');
const speedSel = $<HTMLSelectElement>('p-speed');
const clickInput = $<HTMLInputElement>('p-click');
const recctl = $<HTMLDetailsElement>('recctl');
const cueEl = $('cue');
const reportEl = $('report');
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** 녹음 → 지휘 화면이 쓰는 악보 모양 (음은 없고 박 · 마디만) */
function recScore(meta: RecMeta, d: RecData): Score {
  const a = d.analysis;
  return {
    id: `rec:${meta.id}`,
    title: meta.title,
    composer: '내 클래식 파일',
    about: '내 녹음 (이 브라우저에만 저장)',
    beatsPerBar: a.meter,
    beatUnit: 1,
    anacrusis: a.phase,
    keySig: 0,
    clefs: [{ beat: 0, clef: 'treble' }],
    marks: [],
    practiceBpm: Math.round(a.bpm),
    bpm: Math.round(a.bpm),
    parts: REC_PARTS,
    notes: [],
    lengthBeats: Math.max(1, a.beats.length - 1),
  };
}

function setRecUi(on: boolean): void {
  recctl.hidden = !on;
  $('p-bpm-row').hidden = on;
  $('p-speed-row').hidden = !on;
  $('p-click-row').hidden = !on;
  $('rate-box').hidden = !on;
  $('rep-open').hidden = !on;
  cueEl.hidden = !on;
  if (!on) hideReport();
}

function refreshRecInfo(): void {
  if (!rec) return;
  const a = rec.data.analysis;
  for (const b of recctl.querySelectorAll<HTMLButtonElement>('[data-meter]')) b.setAttribute('aria-pressed', String(Number(b.dataset.meter) === a.meter));
  const sc = a.meterScores;
  $('rc-info').textContent = `자동 추정 ${a.meterAuto}박자 (뚜렷함 2박 ${sc[2]} · 3박 ${sc[3]} · 4박 ${sc[4]}) · 약 ${Math.round(a.bpm)} BPM · 박 ${a.beats.length}개`;
}

/** 분석이 바뀐 뒤: 구간 · 지도 · 악보 모양을 다시 */
function applyRec(): void {
  if (!rec) return;
  rec.L = layout(rec.data.features, rec.data.analysis);
  rec.tl = new Timeline(rec.data.analysis, rec.L);
  score = recScore(rec.meta, rec.data);
  recPlayer.setBeats(rec.data.analysis.beats);
  recPlayer.startBeat = 0;
  recPlayer.isDownbeat = (k) => beatInBar(score, k) === 0;
  refreshRecInfo();
  reset();
}

async function selectRec(id: string): Promise<void> {
  const token = ++loadToken;
  loaded = false;
  showMessage('녹음 불러오는 중…');
  const data = await loadRec(id);
  const meta = recList.find((r) => r.id === id);
  if (token !== loadToken) return;
  if (!data || !meta) {
    showMessage('저장된 녹음을 찾지 못했습니다', '파일을 다시 추가해 주세요');
    return;
  }
  player.stop();
  rec = { meta, data, L: layout(data.features, data.analysis), tl: null as unknown as Timeline };
  rec.tl = new Timeline(data.analysis, rec.L);
  score = recScore(meta, data);
  songSelect.value = `rec:${id}`;
  try {
    localStorage.setItem('airband.conduct.song', `rec:${id}`);
  } catch {
    // 저장 불가
  }
  await recPlayer.load(data.blob, data.analysis.beats);
  if (token !== loadToken) return;
  recPlayer.isDownbeat = (k) => beatInBar(score, k) === 0;
  recPlayer.startBeat = 0;
  orch?.setParts(REC_PARTS);
  orch?.setMeter(score.beatsPerBar, score.anacrusis);
  sections = seatsFor(score);
  scoreView = new ScoreView(score);
  $('title').textContent = meta.title;
  $('composer').textContent = `내 클래식 파일 · ${fmtTime(data.analysis.durationMs)}`;
  $('about').textContent = esc(meta.title);
  setRecUi(true);
  refreshRecInfo();
  loaded = true;
  reset();
}

/** 분석은 일꾼 스레드에서 (안 되면 이 화면에서) */
async function analyzeInWorker(pcm: Float32Array, onProgress: (p: number) => void): Promise<{ features: Features; analysis: RecAnalysis }> {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./rec_worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  if (!worker) {
    const features = await extractFeatures(pcm, FEAT_SR, onProgress);
    return { features, analysis: analyzeRecording(features) };
  }
  const w = worker;
  return new Promise((resolve, reject) => {
    w.onmessage = (ev: MessageEvent<{ progress?: number; error?: string; features?: Features; analysis?: RecAnalysis }>) => {
      const d = ev.data;
      if (d.progress !== undefined) return onProgress(d.progress);
      w.terminate();
      if (d.error || !d.features || !d.analysis) reject(new Error(d.error ?? '분석 실패'));
      else resolve({ features: d.features, analysis: d.analysis });
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message || '분석 일꾼 오류'));
    };
    w.postMessage({ pcm }, [pcm.buffer]);
  });
}

const fmtTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, '0')}`;
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;

/** 파일 추가: 디코딩(11025Hz) → 모노 → 특징 → 박 · 박자 분석 → 이 브라우저에 저장 → 바로 고름 */
async function addFiles(files: File[]): Promise<void> {
  const audio = files.filter((f) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name));
  if (!audio.length) return showMessage('음악 파일이 아닙니다', 'mp3 · m4a · wav · ogg · flac 파일을 골라 주세요');
  let lastId = '';
  for (const file of audio) {
    const title = titleOfFile(file.name);
    try {
      loaded = false;
      ++loadToken;
      showMessage(`🎻 「${esc(title)}」 소리 푸는 중…`, '파일은 이 브라우저에만 저장되고 어디에도 올라가지 않습니다');
      // 분석용 표본율로 바로 풀면(OfflineAudioContext) 긴 곡도 메모리를 적게 쓴다
      const off = new OfflineAudioContext(1, FEAT_SR, FEAT_SR);
      const buf = await off.decodeAudioData(await file.arrayBuffer());
      const pcm = new Float32Array(buf.length);
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const ch = buf.getChannelData(c);
        for (let i = 0; i < pcm.length; i++) pcm[i] += ch[i] / buf.numberOfChannels;
      }
      const t0 = performance.now();
      const { features, analysis } = await analyzeInWorker(pcm, (p) => showMessage(`🎻 「${esc(title)}」 박 · 박자 분석 중… ${Math.round(p * 100)}%`, `${fmtTime(buf.duration * 1000)} 길이`));
      console.info(`[지휘] 분석 ${Math.round(performance.now() - t0)}ms · ${analysis.bpm.toFixed(1)} BPM · ${analysis.meter}박자`, analysis.meterScores);
      const id = fileIdOf(file);
      const meta: RecMeta = { id, title, size: file.size, durationMs: analysis.durationMs, bpm: analysis.bpm, meter: analysis.meter, addedAt: Date.now() };
      const saved = await saveRec(meta, { id, blob: file, features, analysis });
      if (!saved) console.warn('이 브라우저에 저장하지 못해 이번 방문 동안만 씁니다');
      lastId = id;
    } catch (err) {
      console.warn('녹음 분석 실패', err);
      showMessage(`「${esc(title)}」을(를) 열지 못했습니다`, err instanceof Error ? esc(err.message) : '');
      return;
    }
  }
  recList = await listRecs();
  fillSongSelect();
  if (lastId) await selectRec(lastId);
}

$('rec-add').addEventListener('click', () => recFile.click());
recFile.addEventListener('change', () => {
  const files = [...(recFile.files ?? [])];
  recFile.value = '';
  if (files.length) void addFiles(files);
});
// 화면에 끌어다 놓기
const stageEl = $('stage');
window.addEventListener('dragover', (ev) => {
  if (!ev.dataTransfer?.types.includes('Files')) return;
  ev.preventDefault();
  stageEl.classList.add('drop');
});
window.addEventListener('dragleave', (ev) => {
  if (ev.relatedTarget === null) stageEl.classList.remove('drop');
});
window.addEventListener('drop', (ev) => {
  stageEl.classList.remove('drop');
  if (!ev.dataTransfer?.files.length) return;
  ev.preventDefault();
  void addFiles([...ev.dataTransfer.files]);
});

/** 고친 분석을 저장 */
function saveRecChange(): void {
  if (!rec) return;
  const a = rec.data.analysis;
  rec.meta = { ...rec.meta, bpm: a.bpm, meter: a.meter };
  recList = recList.map((r) => (r.id === rec!.meta.id ? rec!.meta : r));
  fillSongSelect();
  void updateRec(rec.meta, rec.data);
}
for (const b of recctl.querySelectorAll<HTMLButtonElement>('[data-meter]')) {
  b.addEventListener('click', () => {
    if (!rec) return;
    const m = Number(b.dataset.meter) as Meter;
    const a = rec.data.analysis;
    a.meter = m;
    a.phase = phaseFor(rec.data.features, a, m);
    applyRec();
    saveRecChange();
  });
}
$('rc-shift').addEventListener('click', () => {
  if (!rec) return;
  const a = rec.data.analysis;
  a.phase = (a.phase + 1) % a.meter;
  applyRec();
  saveRecChange();
});
const retempo = (factor: number) => {
  if (!rec) return;
  const old = rec.data.analysis;
  const a = analyzeRecording(rec.data.features, { bpmHint: Math.max(42, Math.min(195, old.bpm * factor)), meter: old.meter });
  a.meterAuto = old.meterAuto;
  rec.data.analysis = a;
  applyRec();
  saveRecChange();
  showJudge(`약 ${Math.round(a.bpm)} BPM`, '#93c5fd');
};
$('rc-half').addEventListener('click', () => retempo(0.5));
$('rc-double').addEventListener('click', () => retempo(2));
$('rc-del').addEventListener('click', async () => {
  if (!rec || !confirm(`「${rec.meta.title}」을(를) 이 브라우저에서 지울까요? (원본 파일은 그대로)`)) return;
  await deleteRec(rec.meta.id);
  recList = await listRecs();
  rec = null;
  fillSongSelect();
  await selectSong(SONGS[0].id);
});

// 곡 지도 누르기: 연주 전이면 그 마디부터
scoreCanvas.addEventListener('pointerdown', (ev) => {
  if (!rec || (recPlayer.state !== 'waiting' && recPlayer.state !== 'done')) return;
  const r = scoreCanvas.getBoundingClientRect();
  recPlayer.startBeat = rec.tl.beatAtX(ev.clientX - r.left, r.width);
  reset();
});

/** 위쪽 미리 알림: 지금 구간 + 다가오는 변화 ("4마디 뒤 크게!") */
let cueHtml = '';
function drawCue(beat: number): void {
  if (!rec) return;
  const { sections, cues } = rec.L;
  const a = rec.data.analysis;
  const b = Number.isFinite(beat) ? beat : recPlayer.startBeat;
  const bar = Math.max(0, Math.floor((b - a.phase) / a.meter));
  const sec = sections.find((s) => bar >= s.bar0 && bar < s.bar1) ?? sections[0];
  let html = '';
  if (sec) {
    const how = sec.kind === 'quiet' ? '작게 지휘' : sec.kind === 'loud' ? '크게 지휘' : '보통 크기로';
    html += `<span class="now" style="background:${SECTION_COLOR_OF[sec.kind]}">지금 ${esc(sec.label)} — ${how} · ${bar + 1}마디</span>`;
  }
  const next = cues.find((c) => c.bar > bar && c.bar - bar <= 8);
  const here = cues.find((c) => c.bar === bar || c.bar === bar - 1);
  if (next) {
    const n = next.bar - bar;
    html += `<span class="next${n <= 2 ? ' soon' : ''}">${n}마디 뒤 ${esc(next.text)}</span>`;
  } else if (here && Number.isFinite(beat)) html += `<span class="next soon">지금! ${esc(here.text)}</span>`;
  if (html !== cueHtml) {
    cueHtml = html;
    cueEl.innerHTML = html;
  }
}
const SECTION_COLOR_OF = { quiet: '#93c5fd', mid: '#5eead4', loud: '#fdba74' } as const;

function showReport(): void {
  if (!rec || !reportEl.hidden) return;
  // 연습의 한 마디 앞 들어가기 박은 빼고 센다
  const crossed = new Map([...recPlayer.crossed].filter(([k]) => k >= recPlayer.startBeat));
  const rep = buildReport(rec.data.analysis, rec.L, recIctus.filter((e) => e.k >= recPlayer.startBeat), crossed, mode === 'live' ? 'live' : 'fixed', recPlayer.speed);
  $('rep-body').innerHTML = rep.html;
  reportEl.hidden = false;
  rep.draw(reportEl.querySelector<HTMLCanvasElement>('#rep-graph')!);
  lastReport = rep.summary;
}
function hideReport(): void {
  reportEl.hidden = true;
}
let lastReport: ReturnType<typeof buildReport>['summary'] | null = null;
$('rep-close').addEventListener('click', hideReport);
$('rep-open').addEventListener('click', () => {
  if (!rec) return;
  hideReport();
  if (recPlayer.state === 'playing' || recPlayer.state === 'holding') recPlayer.end(); // 끝 상태가 되면 그리기에서 성적표를 띄운다
  else showReport();
});
speedSel.addEventListener('change', () => {
  if (rec && recPlayer.state !== 'playing') reset();
});
clickInput.addEventListener('change', () => (recPlayer.metronome = mode === 'practice' && clickInput.checked));

// 시험 · 디버그용: 헤드리스 시험에서 배속 · 상태를 읽는다
(window as unknown as { __conduct: object }).__conduct = {
  get state() {
    return clock().state;
  },
  get rate() {
    return recPlayer.playbackRate;
  },
  get ctxState() {
    return player.ctx.state;
  },
  get prep() {
    return recPlayer.prepCount;
  },
  get now() {
    return player.ctx.currentTime;
  },
  get beatsSeen() {
    return beatCount;
  },
  get loaded() {
    return loaded;
  },
  get beat() {
    return clock().beatAt(player.ctx.currentTime);
  },
  get media() {
    return recPlayer.audio.currentTime;
  },
  get analysis() {
    return rec ? { ...rec.data.analysis, beats: rec.data.analysis.beats.length, sections: rec.L.sections.length, cues: rec.L.cues.length } : null;
  },
  get report() {
    return lastReport;
  },
};

// ---------------------------------------------------------------------------
// 시작
// ---------------------------------------------------------------------------
const songSelect = $<HTMLSelectElement>('song');
let loadToken = 0;

/** 곡 바꾸기: 악보 · 무대 · 템포를 새 곡으로, 필요한 악기 소리만 더 받는다 */
async function selectSong(id: string): Promise<void> {
  if (id === '__add') {
    songSelect.value = rec ? `rec:${rec.meta.id}` : score.id;
    recFile.click();
    return;
  }
  if (id.startsWith('rec:')) return selectRec(id.slice(4));
  rec = null;
  recPlayer.reset();
  setRecUi(false);
  score = SONGS.find((s) => s.id === id) ?? SONGS[0];
  songSelect.value = score.id;
  try {
    localStorage.setItem('airband.conduct.song', score.id);
  } catch {
    // 저장 불가 — 다음 방문에는 첫 곡
  }
  player.setScore(score);
  scoreView = new ScoreView(score);
  sections = seatsFor(score);
  orch?.setParts(score.parts);
  orch?.setMeter(score.beatsPerBar, score.anacrusis);
  bpmInput.value = String(score.practiceBpm);
  $('p-bpm-v').textContent = bpmInput.value;
  $('title').textContent = score.title;
  $('composer').textContent = score.composer;
  $('about').textContent = score.about;
  loaded = false;
  reset();
  const token = ++loadToken;
  try {
    await player.load((done, total) => token === loadToken && showMessage(`악기 소리 불러오는 중… ${done} / ${total}`));
    if (token !== loadToken) return;
    loaded = true;
    renderMessage();
  } catch (err) {
    showMessage('악기 소리를 불러오지 못했습니다', err instanceof Error ? err.message : String(err));
  }
}
/** 곡 목록: 내장 곡 + 🎻 내 클래식 파일 + 추가 */
function fillSongSelect(): void {
  const opt = (value: string, text: string) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  const builtIn = document.createElement('optgroup');
  builtIn.label = '🎼 내장 곡 (오케스트라 소리)';
  builtIn.append(...SONGS.map((s) => opt(s.id, `${s.title} — ${s.composer.split(' · ')[0]}`)));
  const mine = document.createElement('optgroup');
  mine.label = '🎻 내 클래식 파일 (이 브라우저에만)';
  mine.append(...recList.map((r) => opt(`rec:${r.id}`, `${r.title} · ${r.meter}박자`)), opt('__add', '＋ 녹음 파일 추가…'));
  songSelect.replaceChildren(builtIn, mine);
  songSelect.value = rec ? `rec:${rec.meta.id}` : score.id;
}
songSelect.addEventListener('change', () => void selectSong(songSelect.value));

async function start(): Promise<void> {
  const support = webBluetoothSupport();
  if (!support.ok) {
    const el = $('support');
    el.textContent = support.reason!;
    el.hidden = false;
    connectBtn.disabled = true;
  }
  resize();
  setMode('practice');
  requestAnimationFrame(draw);
  let saved = '';
  try {
    saved = localStorage.getItem('airband.conduct.song') ?? '';
  } catch {
    saved = '';
  }
  recList = await listRecs();
  fillSongSelect();
  if (saved.startsWith('rec:') && !recList.some((r) => `rec:${r.id}` === saved)) saved = '';
  await selectSong(saved || SONGS[0].id);
}
void start();
