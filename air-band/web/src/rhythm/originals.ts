// Air Band 오리지널 곡: 브라우저가 직접 연주하는 반주(베이스 · 화음 · 멜로디) + 드럼 악보
//
// [한눈에 보기]
//   곡 = 장르(드럼 그루브 · 베이스 · 소리 색) + 코드 진행 + 짧은 멜로디(hook) + 곡 구성(인트로 · 벌스 · 프리 · 후렴 …)
//   buildOriginal(곡, 난이도, 손 수) ─▶ chart    : 내가 칠 드럼 노트 (판정)
//                                    ├▶ backing  : 반주 + 내가 안 치는 드럼 (게임이 대신 연주)
//                                    └▶ sections : 구간 이름 · 시작 시각 (화면에 "CHORUS!" 같은 표시)
//
// [설명] 순수 드럼 게임 느낌
//   반주에는 "내가 칠 드럼"이 들어 있지 않다. 맞히면 그 드럼 소리가 나고, 놓치면 비어 있다 → 내가 밴드의 드러머.
//   난이도가 낮으면 어려운 드럼(하이햇 8분음표 등)은 게임이 대신 치고, 나는 스네어 · 크래시 같은 큰 박만 친다.
//   유튜브와 달리 광고 · 버퍼링이 없고, 소리를 오디오 엔진이 정확한 시각에 내므로 판정이 가장 정확하다.
//
// [설명] 저작권
//   곡 · 멜로디 · 코드는 모두 이 저장소에서 새로 만든 것이다 (흔한 코드 진행 + 직접 쓴 짧은 멜로디). 기존 곡을 베끼지 않는다.

import { LANE_OF, type Chart, type DrumName } from './charts';
import type { Level } from './music';

type Bar = Partial<Record<DrumName, string>>; // 16칸 (16분음표)
export type SectionName = 'intro' | 'verse' | 'pre' | 'chorus' | 'break' | 'outro';
type Quality = 'M' | 'm' | '7' | 'M7' | 'm7' | 'sus';
type Chord = [number, Quality]; // [조의 으뜸음에서 반음 수, 화음 종류]
export type BassStyle = 'root8' | 'octave' | 'pump' | 'walk' | 'long' | 'funk';
export type PadTone = 'saw' | 'ep' | 'organ' | 'square';
export type LeadTone = 'pluck' | 'saw' | 'bell' | 'square';

interface Grooves {
  intro: Bar;
  verse: Bar;
  pre: Bar;
  chorus: Bar;
  fill: Bar;
  fillBig: Bar;
}

export interface Style {
  genre: string;
  hue: number; // 카드 · 무대 색
  grooves: Grooves;
  bass: BassStyle;
  pad: PadTone;
  lead: LeadTone;
}

export interface OriginalSong {
  id: string;
  title: string;
  emoji: string;
  style: Style;
  bpm: number;
  level: Level; // 추천 난이도
  key: number; // 으뜸음 MIDI 번호 (베이스 음역, 예: 45 = A2)
  prog: Partial<Record<SectionName, Chord[]>>; // 마디마다 화음 하나, 구간 길이만큼 반복
  hook: number[]; // 후렴 멜로디: 16칸마다 화음 구성음 번호(0 밑음 · 1 · 2 · 3 = 한 옥타브 위 밑음), -1 쉼
  arp?: number[]; // 벌스 반주 분산화음 (없으면 쉼)
  form?: [SectionName, number][];
  why: string;
}

// ---------------------------------------------------------------------------
// 장르별 드럼 그루브
// ---------------------------------------------------------------------------
const FILL_8: Bar = { kick: 'x...............', snare: 'x.x.x.x.........', tom: '........x.x.x.x.' };
const FILL_16: Bar = { kick: 'x...............', snare: 'x.x.xxxx........', tom: '........xxxx.x.x' };

const BAND: Style = {
  genre: '밴드 록',
  hue: 205,
  grooves: {
    intro: { kick: 'x.......x.......', hihat: 'x...x...x...x...' },
    verse: { kick: 'x.....x.x.......', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x.x...x.x.x.....', snare: '....x.......x...', hihat: 'x...x...x...x...' },
    chorus: { kick: 'x...x.x.x...x.x.', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: FILL_8,
    fillBig: FILL_16,
  },
  bass: 'root8',
  pad: 'saw',
  lead: 'saw',
};

const KPOP: Style = {
  genre: 'K-POP 댄스',
  hue: 300,
  grooves: {
    intro: { kick: 'x...x...x...x...', hihat: '..x...x...x...x.' },
    verse: { kick: 'x...x...x...x...', snare: '....x.......x...', hihat: '..x...x...x...x.' },
    pre: { kick: 'x.......x.......', snare: 'x...x...x.x.x.x.', hihat: '' },
    chorus: { kick: 'x...x...x...x...', snare: '....x.......x.x.', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: { kick: 'x...x...........', snare: '........x.x.xxxx' },
    fillBig: { kick: 'x...............', snare: 'x.x.x.x.xxxxxxxx' },
  },
  bass: 'octave',
  pad: 'saw',
  lead: 'pluck',
};

const PUNK: Style = {
  genre: '팝 펑크',
  hue: 345,
  grooves: {
    intro: { kick: 'x.......x.......', snare: '....x.......x...', crash: 'x...............' },
    verse: { kick: 'x.......x.x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x...x...x...x...', snare: '....x.......x...', hihat: 'x...x...x...x...' },
    chorus: { kick: 'x...x...x...x...', snare: '..x...x...x...x.', hihat: 'x...x...x...x...' },
    fill: FILL_8,
    fillBig: { kick: 'x...............', snare: 'x.x.x.x.x.x.....', tom: '............x.x.' },
  },
  bass: 'root8',
  pad: 'saw',
  lead: 'square',
};

const CITY: Style = {
  genre: '시티팝',
  hue: 25,
  grooves: {
    intro: { kick: 'x.........x.....', hihat: 'x.x.x.x.x.x.x.x.' },
    verse: { kick: 'x..x......x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x.....x...x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    chorus: { kick: 'x..x..x...x.....', snare: '....x.......x..x', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: { kick: 'x...............', snare: 'x..x..x.........', tom: '........x..x.x..' },
    fillBig: FILL_16,
  },
  bass: 'walk',
  pad: 'ep',
  lead: 'bell',
};

const BALLAD: Style = {
  genre: '록 발라드',
  hue: 230,
  grooves: {
    intro: { kick: 'x...............', hihat: 'x...x...x...x...' },
    verse: { kick: 'x.........x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x.....x...x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    chorus: { kick: 'x.....x...x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: { kick: 'x...............', snare: 'x...x...x.x.....', tom: '............x.x.' },
    fillBig: { kick: 'x...............', snare: 'x.x.x.x.........', tom: '........x.x.x.x.' },
  },
  bass: 'long',
  pad: 'organ',
  lead: 'bell',
};

const EDM: Style = {
  genre: 'EDM',
  hue: 170,
  grooves: {
    intro: { kick: 'x...x...x...x...', hihat: '..x...x...x...x.' },
    verse: { kick: 'x...x...x...x...', snare: '....x.......x...', hihat: '..x...x...x...x.' },
    pre: { snare: 'x...x...x...x...', kick: 'x...x...x...x...' },
    chorus: { kick: 'x...x...x...x...', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: { snare: 'x.x.x.x.x.x.x.x.' },
    fillBig: { snare: 'x.x.x.x.xxxxxxxx' },
  },
  bass: 'pump',
  pad: 'square',
  lead: 'saw',
};

const HARD: Style = {
  genre: '하드 록',
  hue: 15,
  grooves: {
    intro: { kick: 'x.x.....x.x.....', crash: 'x.......x.......' },
    verse: { kick: 'x.x.....x.x.....', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x.x.x.x.x.x.x.x.', snare: '....x.......x...', crash: 'x...............' },
    chorus: { kick: 'x.x...x.x.x...x.', snare: '....x.......x...', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: FILL_8,
    fillBig: FILL_16,
  },
  bass: 'root8',
  pad: 'saw',
  lead: 'saw',
};

const FUNK: Style = {
  genre: '펑크(Funk)',
  hue: 50,
  grooves: {
    intro: { kick: 'x..x..x...x..x..', hihat: 'x.x.x.x.x.x.x.x.' },
    verse: { kick: 'x..x..x...x..x..', snare: '....x..x....x...', hihat: 'x.x.x.x.x.x.x.x.' },
    pre: { kick: 'x.....x...x.....', snare: '....x.......x...', hihat: 'x.xxx.xxx.xxx.xx' },
    chorus: { kick: 'x..x..x...x..x..', snare: '....x..x....x..x', hihat: 'x.x.x.x.x.x.x.x.' },
    fill: { kick: 'x...............', snare: 'x.xxx.x.', tom: '........x.xxx.x.' },
    fillBig: { kick: 'x...............', snare: 'xxxx....xxxx....', tom: '....xxxx....x...' },
  },
  bass: 'funk',
  pad: 'ep',
  lead: 'pluck',
};

// ---------------------------------------------------------------------------
// 곡 목록
// ---------------------------------------------------------------------------
const POP_PROG: Chord[] = [[0, 'M'], [7, 'M'], [9, 'm'], [5, 'M']]; // I V vi IV
const SAD_PROG: Chord[] = [[9, 'm'], [5, 'M'], [0, 'M'], [7, 'M']]; // vi IV I V
const ROYAL: Chord[] = [[5, 'M7'], [7, '7'], [4, 'm7'], [9, 'm']]; // IV V iii vi
const MINOR: Chord[] = [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']]; // i VI III VII
const CITY_PROG: Chord[] = [[5, 'M7'], [4, 'm7'], [2, 'm7'], [7, '7']];
const BUILD: Chord[] = [[5, 'M'], [7, 'M'], [5, 'M'], [7, 'sus']];

export const ORIGINALS: OriginalSong[] = [
  {
    id: 'o-first-stage',
    title: '첫 무대',
    emoji: '🎤',
    style: BAND,
    bpm: 92,
    level: 1,
    key: 40, // E
    prog: { verse: POP_PROG, pre: BUILD, chorus: POP_PROG },
    hook: [2, -1, 2, -1, 1, -1, 0, -1, 1, -1, 2, -1, 3, -1, -1, -1],
    arp: [0, -1, 2, -1, 1, -1, 2, -1, 0, -1, 2, -1, 1, -1, 2, -1],
    why: '느린 밴드 록 · 처음 치는 곡',
  },
  {
    id: 'o-rain-ballad',
    title: '빗소리 발라드',
    emoji: '🌧',
    style: BALLAD,
    bpm: 74,
    level: 1,
    key: 38, // D
    prog: { verse: SAD_PROG, pre: [[5, 'M'], [7, 'sus'], [7, 'M'], [7, 'M']], chorus: POP_PROG },
    hook: [0, -1, -1, 1, 2, -1, -1, -1, 3, -1, 2, -1, 1, -1, -1, -1],
    arp: [0, -1, 1, -1, 2, -1, 1, -1, 0, -1, 1, -1, 2, -1, 3, -1],
    why: '느린 4분의 4박자 · 크게 쾅 치는 후렴',
  },
  {
    id: 'o-after-school',
    title: '방과 후 밴드',
    emoji: '🎸',
    style: BAND,
    bpm: 138,
    level: 2,
    key: 43, // G
    prog: { verse: POP_PROG, pre: BUILD, chorus: SAD_PROG },
    hook: [0, -1, 1, 2, -1, 2, 1, -1, 0, -1, 1, 2, 3, -1, 2, -1],
    arp: [0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2],
    why: '청춘 밴드 K-POP 느낌 · 시원한 8비트',
  },
  {
    id: 'o-neon-rush',
    title: '네온 러시',
    emoji: '💜',
    style: KPOP,
    bpm: 122,
    level: 2,
    key: 41, // F
    prog: { verse: MINOR, pre: BUILD, chorus: ROYAL },
    hook: [2, -1, 2, 3, -1, 2, -1, 1, -1, 1, 2, -1, 0, -1, -1, -1],
    arp: [0, -1, -1, 2, -1, -1, 1, -1, 0, -1, -1, 2, -1, -1, 3, -1],
    why: '쿵쿵쿵쿵 댄스 · 프리에서 스네어가 몰아침',
  },
  {
    id: 'o-city-drive',
    title: '시티 드라이브',
    emoji: '🌃',
    style: CITY,
    bpm: 104,
    level: 2,
    key: 45, // A
    prog: { verse: CITY_PROG, pre: [[2, 'm7'], [4, 'm7'], [5, 'M7'], [7, '7']], chorus: CITY_PROG },
    hook: [3, -1, 2, -1, 1, 2, -1, 0, -1, -1, 1, -1, 2, -1, 1, -1],
    arp: [0, -1, 1, 2, -1, 1, -1, 3, -1, 2, -1, 1, -1, -1, 2, -1],
    why: '밤 도로 레트로 그루브 · 엇박 킥',
  },
  {
    id: 'o-jump',
    title: '점프 점프',
    emoji: '⚡',
    style: PUNK,
    bpm: 168,
    level: 3,
    key: 40, // E
    prog: { verse: POP_PROG, pre: [[9, 'm'], [5, 'M'], [7, 'M'], [7, 'M']], chorus: POP_PROG },
    hook: [0, 0, -1, 1, -1, 2, -1, 2, 1, -1, 0, -1, 1, -1, -1, -1],
    why: '빠른 팝 펑크 · 후렴은 쿵짝쿵짝 투스텝',
  },
  {
    id: 'o-drop',
    title: '드롭 더 비트',
    emoji: '🔊',
    style: EDM,
    bpm: 128,
    level: 3,
    key: 42, // F#
    prog: { verse: MINOR, pre: BUILD, chorus: MINOR },
    hook: [0, -1, 0, 2, -1, 0, -1, 3, -1, 2, -1, 0, 1, -1, 2, -1],
    arp: [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 3],
    why: '빌드업 스네어 롤 → 드롭!',
  },
  {
    id: 'o-thunder',
    title: '썬더 로드',
    emoji: '🤘',
    style: HARD,
    bpm: 126,
    level: 3,
    key: 40, // E
    prog: { verse: [[0, 'm'], [0, 'm'], [10, 'M'], [5, 'M']], pre: [[8, 'M'], [10, 'M'], [8, 'M'], [10, 'M']], chorus: MINOR },
    hook: [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, -1],
    why: '묵직한 하드 록 · 탐 필인 많음',
  },
  {
    id: 'o-groove',
    title: '그루브 머신',
    emoji: '🕺',
    style: FUNK,
    bpm: 100,
    level: 4,
    key: 43, // G
    prog: { verse: [[0, '7'], [0, '7'], [5, '7'], [0, '7']], pre: [[2, 'm7'], [7, '7'], [2, 'm7'], [7, '7']], chorus: [[0, '7'], [5, '7'], [0, '7'], [7, '7']] },
    hook: [0, -1, 1, 0, -1, 2, -1, 1, 0, -1, -1, 3, -1, 2, 1, -1],
    arp: [0, -1, 0, -1, -1, 2, -1, -1, 0, -1, 1, -1, -1, 2, -1, -1],
    why: '엇박 킥 · 고스트 스네어 · 16분음표 필인',
  },
];

// ---------------------------------------------------------------------------
// 난이도
// ---------------------------------------------------------------------------
/** 난이도마다: 내가 칠 드럼 · 칸 간격 (4 = 4분음표마다, 2 = 8분음표, 1 = 16분음표) */
const LEVEL_RULE: Record<Level, { drums: DrumName[]; grid: number; desc: string }> = {
  1: { drums: ['snare', 'crash'], grid: 4, desc: '스네어 · 크래시만, 박마다' },
  2: { drums: ['snare', 'crash', 'tom', 'hihat'], grid: 4, desc: '모든 드럼, 박마다 (4분음표)' },
  3: { drums: ['snare', 'crash', 'tom', 'hihat'], grid: 2, desc: '8분음표 · 하이햇 리듬' },
  4: { drums: ['snare', 'crash', 'tom', 'hihat'], grid: 1, desc: '16분음표 필인 · 엇박까지 전부' },
};
export const levelDesc = (lv: Level) => LEVEL_RULE[lv].desc;

// ---------------------------------------------------------------------------
// 악보 + 반주 만들기
// ---------------------------------------------------------------------------
export type BackingEvent =
  | { time: number; kind: 'drum'; lane: number; vel: number }
  | { time: number; kind: 'bass'; midi: number; dur: number; vel: number }
  | { time: number; kind: 'pad'; midis: number[]; dur: number }
  | { time: number; kind: 'lead'; midi: number; dur: number; vel: number; soft?: boolean };

export interface OriginalBuild {
  chart: Chart;
  backing: BackingEvent[];
  sections: { name: SectionName; time: number; energy: number }[];
}

const DEFAULT_FORM: [SectionName, number][] = [
  ['intro', 2],
  ['verse', 8],
  ['pre', 4],
  ['chorus', 8],
  ['break', 4],
  ['pre', 4],
  ['chorus', 8],
  ['outro', 2],
];
const ENERGY: Record<SectionName, number> = { intro: 0.35, verse: 0.5, pre: 0.75, chorus: 1, break: 0.4, outro: 0.8 };

const INTERVALS: Record<Quality, number[]> = {
  M: [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus: [0, 5, 7],
};

/** 화음 구성음 번호(0 · 1 · 2 · 3 …) → MIDI. 3 이상은 한 옥타브 위 */
function chordTone(root: number, q: Quality, idx: number): number {
  const iv = INTERVALS[q].slice(0, 3);
  return root + iv[idx % 3] + 12 * Math.floor(idx / 3);
}

function barGroove(song: OriginalSong, sec: SectionName, i: number, len: number, isLastSection: boolean): Bar {
  const g = song.style.grooves;
  const lastBar = i === len - 1;
  let bar: Bar;
  if (sec === 'outro') {
    bar = lastBar ? { crash: 'x...............', kick: 'x...............' } : { ...g.chorus };
  } else if (sec === 'intro') {
    bar = lastBar ? { ...g.fill } : { ...g.intro };
  } else if (sec === 'break') {
    bar = lastBar ? { ...g.fill } : { kick: g.verse.kick, hihat: 'x...x...x...x...' };
  } else {
    const base = sec === 'chorus' ? g.chorus : sec === 'pre' ? g.pre : g.verse;
    // 구간 끝 마디는 필인 (후렴 · 프리 끝은 큰 필인), 8마디 구간의 4마디째는 작은 필인
    bar = lastBar && !isLastSection ? { ...(sec === 'chorus' || sec === 'pre' ? g.fillBig : g.fill) } : { ...base };
    if (!lastBar && len >= 8 && i === 3) bar = { ...base, ...pick(g.fill, ['snare', 'tom']), hihat: base.hihat?.slice(0, 8) + '........' };
  }
  // 구간 첫 마디 첫 박은 크래시 (후렴은 4마디마다)
  if (i === 0 && sec !== 'intro') bar.crash = 'x' + (bar.crash?.slice(1) ?? '...............');
  if (sec === 'chorus' && i === 4) bar.crash = 'x' + (bar.crash?.slice(1) ?? '...............');
  if (bar.crash) bar.hihat = (bar.hihat ?? '').padEnd(16, '.').replace(/^x/, '.');
  return bar;
}

const pick = (b: Bar, keys: DrumName[]): Bar => Object.fromEntries(keys.filter((k) => b[k]).map((k) => [k, b[k]]));

/**
 * 곡 → 내가 칠 노트 · 반주 · 구간.
 * @param hands 스틱 수. 1이면 한 칸에 스틱 노트 하나(크래시 > 탐 > 스네어 > 하이햇), 2면 심벌 + 북 같이
 */
export function buildOriginal(song: OriginalSong, level: Level, hands: 1 | 2 = 1): OriginalBuild {
  const beatMs = 60000 / song.bpm;
  const stepMs = beatMs / 4;
  const rule = LEVEL_RULE[level];
  const form = song.form ?? DEFAULT_FORM;
  const notes: Chart['notes'] = [];
  const backing: BackingEvent[] = [];
  const sections: OriginalBuild['sections'] = [];
  let bar = 0;

  form.forEach(([sec, len], si) => {
    sections.push({ name: sec, time: bar * 4 * beatMs, energy: ENERGY[sec] });
    const prog = song.prog[sec === 'break' || sec === 'intro' ? 'verse' : sec === 'outro' ? 'chorus' : sec] ?? song.prog.verse ?? POP_PROG;
    for (let i = 0; i < len; i++, bar++) {
      const t0 = bar * 4 * beatMs;
      const groove = barGroove(song, sec, i, len, si === form.length - 1);
      const [rootOff, q] = sec === 'outro' && i === len - 1 ? ([0, 'M'] as Chord) : prog[i % prog.length];
      const root = song.key + rootOff;

      // --- 드럼: 내가 칠 것 vs 게임이 칠 것
      for (let s = 0; s < 16; s++) {
        const time = t0 + s * stepMs;
        if (groove.kick?.[s] === 'x') notes.push({ lane: LANE_OF.kick, time }); // 킥은 페이지가 "자동/내가"를 정함
        const here = (['crash', 'tom', 'snare', 'hihat'] as DrumName[]).filter((d) => groove[d]?.[s] === 'x');
        if (!here.length) continue;
        const mine = new Set<DrumName>();
        if (s % rule.grid === 0) {
          const ok = here.filter((d) => rule.drums.includes(d));
          if (hands === 2) {
            const cym = ok.find((d) => d === 'crash' || d === 'hihat');
            const drum = ok.find((d) => d === 'tom' || d === 'snare');
            if (cym) mine.add(cym);
            if (drum) mine.add(drum);
          } else if (ok.length) mine.add(ok[0]);
        }
        for (const d of here) {
          if (mine.has(d)) notes.push({ lane: LANE_OF[d], time });
          else backing.push({ time, kind: 'drum', lane: LANE_OF[d], vel: d === 'hihat' ? 52 : 78 });
        }
      }

      // --- 베이스
      const b = song.style.bass;
      const bassAt = (step: number, midi: number, steps: number, vel = 90) =>
        backing.push({ time: t0 + step * stepMs, kind: 'bass', midi, dur: steps * stepMs * 0.92, vel });
      const fifth = root + 7;
      if (sec === 'intro' && i < len - 1) bassAt(0, root, 16, 70);
      else if (sec === 'outro' && i === len - 1) bassAt(0, root, 12, 100);
      else if (b === 'long' || sec === 'break') {
        bassAt(0, root, 8);
        bassAt(8, i % 2 ? fifth - 12 : root, 8, 80);
      } else if (b === 'root8') for (let s = 0; s < 16; s += 2) bassAt(s, root, 2, s % 4 ? 78 : 92);
      else if (b === 'octave') for (let s = 0; s < 16; s += 2) bassAt(s, s % 4 ? root + 12 : root, 2, 88);
      else if (b === 'pump') for (let s = 0; s < 16; s += 2) bassAt(s + 1 < 16 ? s + 1 : s, root, 1.6, 95); // 킥 사이 엇박
      else if (b === 'walk') [root, root + INTERVALS[q][1], fifth, root + 12].forEach((m, k) => bassAt(k * 4, m, 3.5, 85));
      else if (b === 'funk') {
        const pat = 'x..x..x...x.x.x.';
        for (let s = 0; s < 16; s++) if (pat[s] === 'x') bassAt(s, s === 12 ? root + 12 : s === 14 ? fifth : root, 1.5, s === 0 ? 100 : 80);
      }

      // --- 화음 (마디 전체)
      const padNotes = INTERVALS[q].map((iv) => root + 24 + iv);
      if (!(sec === 'outro' && i === len - 1) || true) backing.push({ time: t0, kind: 'pad', midis: padNotes, dur: 4 * beatMs * (sec === 'outro' && i === len - 1 ? 1.5 : 0.98) });

      // --- 멜로디: 후렴은 hook, 벌스는 분산화음(작게)
      const line = sec === 'chorus' || (sec === 'outro' && i < len - 1) ? song.hook : sec === 'verse' || sec === 'pre' ? song.arp : undefined;
      if (line) {
        const soft = sec !== 'chorus' && sec !== 'outro';
        for (let s = 0; s < 16; s++) {
          const idx = line[s % line.length];
          if (idx < 0) continue;
          let n = 1;
          while (s + n < 16 && line[(s + n) % line.length] < 0 && n < 4) n++;
          backing.push({ time: t0 + s * stepMs, kind: 'lead', midi: chordTone(root + 36, q, idx), dur: n * stepMs * 0.9, vel: soft ? 45 : 85, soft });
        }
      }
    }
  });

  notes.sort((x, y) => x.time - y.time || x.lane - y.lane);
  backing.sort((x, y) => x.time - y.time);
  const beats = Array.from({ length: bar * 4 }, (_, i) => i * beatMs);
  return { chart: { notes, beats, beatMs, durationMs: bar * 4 * beatMs + beatMs, startMs: 0 }, backing, sections };
}

/** 곡 길이 (ms) */
export function originalLengthMs(song: OriginalSong): number {
  return (song.form ?? DEFAULT_FORM).reduce((s, [, n]) => s + n, 0) * 4 * (60000 / song.bpm);
}

export const SECTION_LABEL: Record<SectionName, string> = {
  intro: 'INTRO',
  verse: 'VERSE',
  pre: 'BUILD UP',
  chorus: 'CHORUS!',
  break: 'BREAK',
  outro: 'FINALE',
};
