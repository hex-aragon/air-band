// 리듬 게임 곡(악보) 데이터
//
// [설명] 악보 적는 법
//   한 마디 = 16칸 (16분음표). 4칸 = 1박. 'x' = 여기서 친다, '.' = 쉼
//     칸 번호  : 1 . . . 2 . . . 3 . . . 4 . . .   ← 박자 세기 "하나 둘 셋 넷"
//     hihat    : x . x . x . x . x . x . x . x .   ← 8분음표로 하이햇
//     snare    : . . . . x . . . . . . . x . . .   ← 2, 4박에 스네어
//   sections는 [마디, 반복 횟수] 목록. 곡 길이 = 모든 마디 수.
//   새 곡을 추가하려면 SONGS 배열에 하나 더 적으면 된다.

export type DrumName = 'snare' | 'kick' | 'hihat' | 'tom' | 'crash';

/** 드럼 이름 → 드럼 class 번호 (audio.ts DRUM_CLASSES · 펌웨어와 같다). 화면의 줄 위치는 main.ts COLUMN_OF가 정한다 */
export const LANE_OF: Record<DrumName, number> = { snare: 0, kick: 1, hihat: 2, tom: 3, crash: 4 };

type Bar = Partial<Record<DrumName, string>>;

interface Section {
  bar: Bar;
  repeat?: number;
}

export interface Song {
  id: string;
  title: string;
  bpm: number; // 1분에 몇 박
  level: 1 | 2 | 3 | 4; // 1 아주 쉬움 · 2 쉬움 · 3 보통 · 4 어려움 (music.ts LEVEL_NAMES)
  emoji?: string;
  description: string;
  sections: Section[];
}

export interface Chart {
  notes: { lane: number; time: number }[]; // time: 곡 시작 기준 ms
  beats: number[]; // 박마다 시각 (ms). 메트로놈·박자선 그리기용
  beatMs: number; // 1박 길이 (ms)
  durationMs: number;
  startMs: number; // 첫 박 시각 (내장 곡은 0, 내 노래는 드럼이 시작하는 곳). 카운트다운 기준
}

const STEPS_PER_BAR = 16;

// 자주 쓰는 마디
const ROCK: Bar = {
  hihat: 'x.x.x.x.x.x.x.x.',
  kick: 'x.......x.x.....',
  snare: '....x.......x...',
};
/** 필인 다음 마디: 첫 박을 하이햇 대신 크래시로 */
const ROCK_CRASH: Bar = {
  crash: 'x...............',
  hihat: '..x.x.x.x.x.x.x.',
  kick: 'x.......x.x.....',
  snare: '....x.......x...',
};
const FILL_SNARE_TOM: Bar = {
  snare: 'x.x.x.x.........',
  tom: '........x.x.x.x.',
};

export const SONGS: Song[] = [
  {
    // We Will Rock You의 "쿵 쿵 짝" 리듬 (음원 없이 리듬만). 킥은 자동으로 나오게 두면 정면(스네어)만 치면 된다
    id: 'stomp-clap',
    title: '쿵쿵짝 연습',
    emoji: '👏',
    bpm: 80,
    level: 1,
    description: 'We Will Rock You의 쿵쿵짝 리듬만 메트로놈으로. 2박 · 4박에 정면으로 "짝". 원곡과 치려면 ⭐ 인기곡에서.',
    sections: [
      { bar: { kick: 'x.x.....x.x.....' }, repeat: 1 },
      { bar: { kick: 'x.x.....x.x.....', snare: '....x.......x...' }, repeat: 7 },
      { bar: { kick: 'x.x.....x.x.....', snare: '....x.......x...', crash: 'x...............' }, repeat: 1 },
      { bar: { kick: 'x.x.....x.x.....', snare: '....x.......x...' }, repeat: 6 },
      { bar: { crash: 'x...............', kick: 'x...............' }, repeat: 1 },
    ],
  },
  {
    id: 'first-steps',
    title: '첫걸음',
    emoji: '👣',
    bpm: 80,
    level: 2,
    description: '4분음표로 천천히. 정면(스네어) → 킥 → 왼쪽(하이햇) → 오른쪽(탐) → 위(크래시) 순서로 방향을 하나씩 익힙니다.',
    sections: [
      { bar: { snare: 'x...x...x...x...' }, repeat: 2 },
      { bar: { kick: 'x.......x.......', snare: '....x.......x...' }, repeat: 2 },
      { bar: { hihat: 'x...x...x...x...' }, repeat: 2 },
      { bar: { kick: 'x.......x.......', snare: '....x.......x...' }, repeat: 1 },
      { bar: { tom: 'x...x...x...x...' }, repeat: 1 },
      { bar: { kick: 'x.......x.......', snare: '....x.......x...' }, repeat: 1 },
      { bar: { crash: 'x.......x.......' }, repeat: 1 },
      { bar: { kick: 'x...............', crash: 'x...............' }, repeat: 1 },
    ],
  },
  {
    id: 'eight-beat-rock',
    title: '8비트 록',
    emoji: '🎸',
    bpm: 96,
    level: 3,
    description: '록의 기본 리듬. 하이햇 8분음표 위에 킥과 스네어, 4마디마다 탐 필인.',
    sections: [
      { bar: { hihat: 'x.x.x.x.x.x.x.x.' }, repeat: 1 },
      { bar: ROCK, repeat: 3 },
      { bar: FILL_SNARE_TOM, repeat: 1 },
      { bar: ROCK_CRASH, repeat: 1 },
      { bar: ROCK, repeat: 2 },
      { bar: { snare: 'x.x.x.x.x.x.x.x.' }, repeat: 1 },
      { bar: ROCK, repeat: 3 },
      { bar: { tom: 'x.x.x.x.', snare: '........x.x.x.x.' }, repeat: 1 },
      { bar: { kick: 'x...............', crash: 'x...............' }, repeat: 1 },
    ],
  },
  {
    id: 'funky-sixteen',
    title: '펑키 16비트',
    emoji: '🕺',
    bpm: 100,
    level: 4,
    description: '엇박 킥과 고스트 스네어가 섞인 펑크 리듬. 16분음표 필인이 나옵니다.',
    sections: [
      { bar: { hihat: 'x.x.x.x.x.x.x.x.', kick: 'x..x..x...x..x..', snare: '....x.......x...' }, repeat: 3 },
      { bar: { snare: 'x.xxx.x.', tom: '........x.xxx.x.' }, repeat: 1 },
      { bar: { hihat: 'x.x.x.x.x.x.x.x.', kick: 'x..x..x...x..x..', snare: '....x..x....x...' }, repeat: 3 },
      { bar: { tom: 'xxxx....xxxx....', snare: '....xxxx....x...' }, repeat: 1 },
      { bar: { hihat: 'x.x.x.x.x.x.x.x.', kick: 'x..x..x...x..x..', snare: '....x..x....x..x' }, repeat: 3 },
      { bar: { snare: 'x.x.x.x.xxxx....', tom: '............x...' }, repeat: 1 },
      { bar: { kick: 'x...............', crash: 'x...............' }, repeat: 1 },
    ],
  },
];

/** 악보 문자열 → 시각(ms)이 붙은 노트 목록 */
export function buildChart(song: Song): Chart {
  const beatMs = 60000 / song.bpm;
  const stepMs = beatMs / 4;
  const notes: Chart['notes'] = [];
  let bar = 0;

  for (const { bar: pattern, repeat = 1 } of song.sections) {
    for (let r = 0; r < repeat; r++, bar++) {
      for (const [drum, steps] of Object.entries(pattern) as [DrumName, string][]) {
        for (let s = 0; s < Math.min(steps.length, STEPS_PER_BAR); s++) {
          if (steps[s] === 'x') notes.push({ lane: LANE_OF[drum], time: (bar * STEPS_PER_BAR + s) * stepMs });
        }
      }
    }
  }

  const beatCount = bar * 4;
  const beats = Array.from({ length: beatCount }, (_, i) => i * beatMs);
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  return { notes, beats, beatMs, durationMs: beatCount * beatMs, startMs: 0 };
}

/**
 * 유튜브 인기곡: 공식 영상(유튜브 임베드)을 틀고 친다. 음원 파일은 들어 있지 않다(저작권 · 유튜브 약관).
 *   유튜브 소리는 읽을 수 없으므로, 노래가 나오면 박마다 몇 번 탭 → 박자 격자 → 악보.
 *   bpm이 0이면 탭 간격만으로 박자를 찾는다(fitTaps). tapEvery = 탭 하나가 몇 박인지.
 * videoId는 2026-11-27 YouTube oEmbed로 영상 · 공식 채널(제목 · 채널 이름) 확인.
 */
export interface PopSong {
  id: string;
  title: string;
  artist: string;
  level: 1 | 2 | 3 | 4;
  emoji: string;
  why: string;
  videoId: string;
  bpm: number;
  tapEvery: 1 | 2;
  tapHint: string;
}
const BEAT = '"쿵 · 짝" 박마다 (발 구르듯 일정하게)';
const pop = (id: string, title: string, artist: string, level: PopSong['level'], emoji: string, why: string, videoId: string): PopSong => ({
  id,
  title,
  artist,
  level,
  emoji,
  why,
  videoId,
  bpm: 0,
  tapEvery: 1,
  tapHint: BEAT,
});

export const POP_SONGS: PopSong[] = [
  pop('apt', 'APT.', 'ROSÉ & Bruno Mars', 2, '🍸', '신나는 록 비트 · 떼창', 'ekr2nIex040'),
  pop('golden', 'Golden', 'HUNTR/X (KPop Demon Hunters)', 2, '✨', '시원한 팝 록 후렴 (공식 가사 영상)', 'yebNIHKAC4A'),
  pop('sodapop', 'Soda Pop', 'Saja Boys (KPop Demon Hunters)', 2, '🥤', '통통 튀는 댄스 비트 (공식 가사 영상)', 'hAyPTJFgFEs'),
  pop('wtts', 'Welcome to the Show', 'DAY6', 2, '🎸', '밴드 드럼 그대로 · 웅장한 후렴', 'RowlrvmyFEk'),
  pop('happy', 'HAPPY', 'DAY6', 2, '😊', '밝은 밴드 8비트 (공식 가사 영상)', '2dFwndi4ung'),
  pop('qwer-gomin', '고민중독', 'QWER', 3, '🎸', '빠른 걸밴드 록', 'ImuWa3SJulY'),
  pop('qwer-sunny', '내 이름 맑음', 'QWER', 2, '☀️', '상쾌한 밴드 팝', 'AlirzLFEHUI'),
  pop('tomboy', 'TOMBOY', '(G)I-DLE', 3, '🖤', '팝 펑크 기타 · 강한 스네어', 'Jh4QFaPmdss'),
  pop('supernova', 'Supernova', 'aespa', 3, '💫', '쿵쿵 울리는 댄스 비트', 'phuiiNCxRMg'),
  pop('antifragile', 'ANTIFRAGILE', 'LE SSERAFIM', 3, '🔥', '라틴 리듬 댄스', 'pyf8cbqyfPs'),
  pop('jump', '뛰어(JUMP)', 'BLACKPINK', 3, '🦘', '하드한 EDM 록 드롭', 'CgCVZdcKcqY'),
  pop('hdd', 'Happy Death Day', 'Xdinary Heroes', 4, '🤘', '밴드 록 · 필인 많음', 'fGubAEGT8f4'),
  pop('good4u', 'good 4 u', 'Olivia Rodrigo', 3, '💥', '팝 펑크 질주', 'gNi_6U5Pm_o'),
  pop('badidea', 'bad idea right?', 'Olivia Rodrigo', 3, '🎸', '거친 개러지 록', 'Dj9qJsJTsjQ'),
  pop('emptiness', 'The Emptiness Machine', 'Linkin Park', 3, '⚙️', '묵직한 록 드럼', 'SRXH9AbT280'),
  pop('enemy', 'Enemy', 'Imagine Dragons x J.I.D', 2, '🥁', '쿵쿵 짝 행진 비트', 'D9G1VOjN_84'),
  pop('slave', 'I WANNA BE YOUR SLAVE', 'Måneskin', 3, '🎤', '록 밴드 그루브', 'yOb9Xaug35M'),
  pop('beautiful', 'Beautiful Things', 'Benson Boone', 2, '🌅', '조용히 시작해서 폭발하는 후렴', 'Oa_RSwwpPaA'),
  pop('hottogo', 'HOT TO GO!', 'Chappell Roan', 2, '💃', '응원 박수 같은 쉬운 비트', 'xaPNR-_Cfn0'),
  pop('espresso', 'Espresso', 'Sabrina Carpenter', 1, '☕', '느긋하고 일정한 그루브', 'eVli-tstM5E'),
];
