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
  /** K-pop이면 true (유튜브 탭의 🇰🇷 K-POP 거르기) */
  kpop: boolean;
  /** 멜론 TOP100 순위 (MELON_DATE 기준). 없으면 차트 밖 */
  melon?: number;
  /** 밴드 곡 (유튜브 탭의 🥁 밴드 · 록): 'k' = K-밴드, 'w' = 해외 록 */
  band?: 'k' | 'w';
}
/** 멜론 차트를 가져온 날 (melon.com/chart/index.htm, 순위만 사용) */
export const MELON_DATE = '2026-11-29';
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
  kpop: false,
});
const kp = (...a: Parameters<typeof pop>): PopSong => ({ ...pop(...a), kpop: true });
/** 멜론 차트 곡: 순위 + K-pop */
const mk = (rank: number, ...a: Parameters<typeof pop>): PopSong => ({ ...pop(...a), kpop: true, melon: rank });
/** 밴드 곡 표시 (K-밴드 'k' · 해외 록 'w') */
const band = (b: 'k' | 'w', p: PopSong): PopSong => ({ ...p, band: b });
const kb = (...a: Parameters<typeof pop>): PopSong => band('k', kp(...a));
const wb = (...a: Parameters<typeof pop>): PopSong => band('w', pop(...a));

// K-pop 최신 인기곡 (2024~2025). videoId는 2026-11-29 oEmbed로 공식 채널(SMTOWN · HYBE LABELS · JYP · STARSHIP 등) 확인.
//   한 줄 설명 · 난이도는 대략. 박자는 노래 틀고 탭으로 찾는다(bpm 0).
export const POP_SONGS: PopSong[] = [
  // 멜론 TOP100 (MELON_DATE) 중 드럼 치기 좋은 아이돌 댄스 · 밴드 곡. 발라드 · 트로트는 뺌.
  //   공식 영상이 없거나 확인 안 된 곡(7위 백화요란 · 90위 Pop Off Pop Off)은 뺌. 32위는 공식 방송 무대(Mnet).
  mk(1, 'meomuru-dream', '꿈꾸던 어른이 되었나요?', '머무르', 2, '🌟', '멜론 1위', 'GxChUrrY4bc'),
  mk(2, 'rescene-with', 'With', 'RESCENE', 2, '🌸', '멜론 2위', 'pey3E47eSc8'),
  mk(3, 'illit-arrest', '체포하겠어 (You’re Under Arrest)', 'ILLIT', 2, '🚓', '멜론 3위', 'V2V9-9VhYJo'),
  mk(4, 'a2o-neon', 'NEON', 'A2O', 2, '💡', '멜론 4위', 'D968qfUZMUE'),
  mk(5, 'bestie-love', '연애의 조건 (Love Options)', 'BESTie', 2, '💌', '멜론 5위', 'NPqtL1dtrlA'),
  mk(6, 'rescene-loveattack', 'LOVE ATTACK', 'RESCENE', 2, '💘', '멜론 6위', '9XttLI0oH0I'),
  mk(8, 'bigbang-giiirip', '기립 (GiiiRIP)', 'BIGBANG', 3, '👑', '멜론 8위', '4EFxXjiWDOM'),
  mk(9, 'rescene-dejavu', 'Deja Vu', 'RESCENE', 2, '🔁', '멜론 9위', 'ZbO9PBdFRdc'),
  mk(10, 'soyeon-quit', '퇴사할게여 (Narr. 기안84)', '소연 (SOYEON)', 2, '🏃‍♀️', '멜론 10위', '7mDDM0eBWR0'),
  mk(11, 'woodz-drowning', 'Drowning', 'WOODZ', 3, '🌊', '멜론 11위', 'tiKFuzpX-NA'),
  mk(14, 'ioi-suddenly', '갑자기', 'I.O.I', 2, '💫', '멜론 14위', 'Jxgbfc89hNI'),
  mk(16, 'ive-lookscankill', 'Looks Can Kill', 'IVE', 3, '👀', '멜론 16위', 'rsNhWkC4neE'),
  mk(17, 'ateez-bad', 'BAD', 'ATEEZ', 3, '🏴‍☠️', '멜론 17위', '-q_S27LbNKU'),
  mk(18, 'cortis-redred', 'REDRED', 'CORTIS', 3, '🔴', '멜론 18위', 'U6BDbXIah-Y'),
  mk(23, 'isegye-rebels', 'REBELS', '이세계아이돌', 3, '🎮', '멜론 23위', 'y-klhPVFblg'),
  mk(24, 'illit-itsme', 'It’s Me', 'ILLIT', 2, '🪞', '멜론 24위', 'bMhDJ0S0OBA'),
  mk(28, 'hwasa-goodbye', 'Good Goodbye', '화사 (HWASA)', 2, '👋', '멜론 28위', 'Qe8fa4b5xNU'),
  mk(30, 'bigbang-biiig', 'BiiiG', 'BIGBANG', 3, '🔊', '멜론 30위', 'L8ZnXgbyUuc'),
  mk(32, 'gd-hsh', 'HOME SWEET HOME (feat. 태양, 대성)', 'G-DRAGON', 3, '🏠', '멜론 32위', 'QtFNIZV_RO8'),
  mk(36, 'yena-catch', '캐치 캐치', 'YENA', 2, '🎣', '멜론 36위', 'NOiyDlWl534'),
  mk(38, 'aespa-lemonade', 'LEMONADE', 'aespa', 2, '🍋', '멜론 38위', '83C3TZ4Zm_o'),
  mk(40, 'do-popcorn', 'Popcorn', '도경수 (D.O.)', 1, '🍿', '멜론 40위', '3AoruwUKQ3I'),
  mk(41, 'h2h-rude', 'RUDE!', 'Hearts2Hearts', 2, '😝', '멜론 41위', 'F7sGJVUrkjQ'),
  mk(45, 'txt-angelbite', 'Angel Bite', 'TXT', 3, '😇', '멜론 45위', 'M9G4guYg-i8'),
  mk(55, 'nmixx-bluevalentine', 'Blue Valentine', 'NMIXX', 3, '💙', '멜론 55위', 'EmeW6li6bbo'),
  mk(57, 'bts-swim', 'SWIM', '방탄소년단', 2, '🏊', '멜론 57위', 'b4iVv91Z6lY'),
  mk(63, 'nmixx-heavy', 'Heavy Serenade', 'NMIXX', 3, '🎻', '멜론 63위', '6Ycn9qZK09I'),
  mk(66, 'bts-dynamite', 'Dynamite', '방탄소년단', 1, '🧨', '멜론 66위', 'gdZLi9oWNZg'),
  mk(69, 'ive-bangbang', 'BANG BANG', 'IVE', 3, '💥', '멜론 69위', '9qkpcLK422o'),
  mk(73, 'kiiikiii-404', '404 (New Era)', 'KiiiKiii', 2, '🧩', '멜론 73위', 'zhHB4dZTChw'),
  band('k', mk(75, 'day6-timeofourlife', '한 페이지가 될 수 있게', 'DAY6', 2, '📖', '멜론 75위', 'vnS_jn2uibs')),
  mk(78, 'allday-crash', 'CRASH', 'ALLDAY PROJECT', 3, '💢', '멜론 78위', 'lQ-w9M447w0'),
  mk(88, 'h2h-lemontang', 'Lemon Tang', 'Hearts2Hearts', 2, '🍋', '멜론 88위', '1VqxWNwgf5Q'),
  mk(89, 'bnd-iloveyou', '오늘만 I LOVE YOU', 'BOYNEXTDOOR', 2, '💗', '멜론 89위', 'B4mLKcVIERs'),
  kp('kdh-howitsdone', "How It's Done", 'HUNTR/X (KPop Demon Hunters)', 3, '⚔️', '케데헌 · 강한 팝 비트 (공식 가사 영상)', 'QGsevnbItdU'),
  kp('kdh-youridol', 'Your Idol', 'Saja Boys (KPop Demon Hunters)', 3, '😈', '케데헌 · 묵직한 댄스 (공식 영상)', 'cWppAbqm9I8'),
  mk(96, 'likejennie', 'like JENNIE', 'JENNIE', 4, '💎', '빠른 클럽 비트', 'JSFG-IE8n_c'),
  kp('dirtywork', 'Dirty Work', 'aespa', 2, '🧽', '느긋한 힙합 그루브', 'M2WTUoy4y6E'),
  kp('famous', 'FAMOUS', 'ALLDAY PROJECT', 3, '🌟', '신나는 파티 비트', 'VjvzYjU1mY0'),
  kp('whatyouwant', 'What You Want', 'CORTIS', 2, '🎧', '기타 리프 · 힙합 비트', 'e2OpbOv_JiQ'),
  kp('thechase', 'The Chase', 'Hearts2Hearts', 2, '🏃', '몽환적인 팝 비트', 'kxUA2wwYiME'),
  kp('rebelheart', 'REBEL HEART', 'IVE', 2, '❤️‍🔥', '시원하게 달리는 팝', 'g36q0ZLvygQ'),
  kp('drip', 'DRIP', 'BABYMONSTER', 3, '💧', '센 힙합 댄스', 'Zp-Jhuhq0bQ'),
  kp('gnarly', 'Gnarly', 'KATSEYE', 4, '🐾', '거칠게 튀는 비트 · 어려움', 'R2-yomhYAj4'),
  band('k', kp('discord', 'Discord', 'QWER', 3, '🎸', '빠른 걸밴드 록', 'WGm2HmXeeRI')),
  kp('goodsobad', 'GOOD SO BAD', 'ZEROBASEONE', 2, '🙃', '경쾌한 팝 댄스', 'V5ACuj_jOnc'),
  kp('dash', 'DASH', 'NMIXX', 4, '💨', '리듬이 휙휙 바뀜 · 어려움', '7UecFm_bSTU'),
  kp('power', 'POWER', 'G-DRAGON', 3, '⚡', '묵직한 힙합 비트', 'NMjhjrBIrG8'),
  mk(62, 'toxic', 'toxic till the end', 'ROSÉ', 2, '🖤', '경쾌한 팝', 'eA0lHNZ1KCA'),
  mk(76, 'whiplash', 'Whiplash', 'aespa', 3, '⚡', '쿵쿵 울리는 일렉트로 댄스', 'jWQx2f-CErU'),
  band('k', kp('maybetomorrow', 'Maybe Tomorrow', 'DAY6', 2, '🌙', '밴드 드럼 감성 록', '0fyZqS0N19o')),
  kp('sticky', 'Sticky', 'KISS OF LIFE', 3, '🍯', '여름 댄스 비트', 'IajeQM00yfE'),
  kp('chkchk', 'Chk Chk Boom', 'Stray Kids', 4, '💥', '센 퍼커션 · 어려움', '0P0aQreFs8w'),
  kp('rockstar', 'ROCKSTAR', 'LISA', 3, '🤘', '센 힙합 비트', 'hbcGx4MGUMg'),
  kp('maestro', 'MAESTRO', 'SEVENTEEN', 3, '🎼', '지휘하듯 웅장한 댄스', 'ThI0pBAbFnk'),
  kp('crazy', 'CRAZY', 'LE SSERAFIM', 3, '🌀', '쉼 없이 쿵쿵 하우스 비트', 'n6B5gQXlB-0'),
  kp('boomboombass', 'Boom Boom Bass', 'RIIZE', 2, '🔊', '펑키 베이스 그루브', '78lNnCitcBM'),
  kp('sheesh', 'SHEESH', 'BABYMONSTER', 3, '🔥', '강한 힙합 드롭', '2wA_b6YHjqQ'),
  kp('supernatural', 'Supernatural', 'NewJeans', 2, '🫧', '그루브 있는 R&B 댄스', 'ZncbtRo7RXs'),
  kp('ewf', 'Earth, Wind & Fire', 'BOYNEXTDOOR', 2, '🌍', '밴드 사운드 팝 록', 'u9nP3qXQA4o'),
  kp('heya', 'HEYA (해야)', 'IVE', 3, '🐯', '동양풍 큰 북 소리', '07EzMbVH3QE'),
  mk(74, 'plottwist', 'plot twist (첫 만남은 계획대로 되지 않아)', 'TWS', 1, '🌱', '상쾌한 청량 팝 · 쉬움', 'hVAc1Vf2ITU'),
  kp('magnetic', 'Magnetic', 'ILLIT', 1, '🧲', '통통 튀는 쉬운 댄스 비트', 'Vk5-c_v4gMU'),
  mk(100, 'apt', 'APT.', 'ROSÉ & Bruno Mars', 2, '🍸', '신나는 록 비트 · 떼창', 'ekr2nIex040'),
  mk(93, 'golden', 'Golden', 'HUNTR/X (KPop Demon Hunters)', 2, '✨', '시원한 팝 록 후렴 (공식 가사 영상)', 'yebNIHKAC4A'),
  kp('sodapop', 'Soda Pop', 'Saja Boys (KPop Demon Hunters)', 2, '🥤', '통통 튀는 댄스 비트 (공식 가사 영상)', 'hAyPTJFgFEs'),
  band('k', mk(92, 'wtts', 'Welcome to the Show', 'DAY6', 2, '🎸', '밴드 드럼 그대로 · 웅장한 후렴', 'RowlrvmyFEk')),
  band('k', mk(84, 'happy', 'HAPPY', 'DAY6', 2, '😊', '밝은 밴드 8비트 (공식 가사 영상)', '2dFwndi4ung')),
  band('k', kp('qwer-gomin', '고민중독', 'QWER', 3, '🎸', '빠른 걸밴드 록', 'ImuWa3SJulY')),
  band('k', kp('qwer-sunny', '내 이름 맑음', 'QWER', 2, '☀️', '상쾌한 밴드 팝', 'AlirzLFEHUI')),
  kp('tomboy', 'TOMBOY', '(G)I-DLE', 3, '🖤', '팝 펑크 기타 · 강한 스네어', 'Jh4QFaPmdss'),
  kp('supernova', 'Supernova', 'aespa', 3, '💫', '쿵쿵 울리는 댄스 비트', 'phuiiNCxRMg'),
  kp('antifragile', 'ANTIFRAGILE', 'LE SSERAFIM', 3, '🔥', '라틴 리듬 댄스', 'pyf8cbqyfPs'),
  mk(91, 'jump', '뛰어(JUMP)', 'BLACKPINK', 3, '🦘', '하드한 EDM 록 드롭', 'CgCVZdcKcqY'),
  band('k', kp('hdd', 'Happy Death Day', 'Xdinary Heroes', 4, '🤘', '밴드 록 · 필인 많음', 'fGubAEGT8f4')),
  band('w', pop('good4u', 'good 4 u', 'Olivia Rodrigo', 3, '💥', '팝 펑크 질주', 'gNi_6U5Pm_o')),
  band('w', pop('badidea', 'bad idea right?', 'Olivia Rodrigo', 3, '🎸', '거친 개러지 록', 'Dj9qJsJTsjQ')),
  band('w', pop('emptiness', 'The Emptiness Machine', 'Linkin Park', 3, '⚙️', '묵직한 록 드럼', 'SRXH9AbT280')),
  band('w', pop('enemy', 'Enemy', 'Imagine Dragons x J.I.D', 2, '🥁', '쿵쿵 짝 행진 비트', 'D9G1VOjN_84')),
  band('w', pop('slave', 'I WANNA BE YOUR SLAVE', 'Måneskin', 3, '🎤', '록 밴드 그루브', 'yOb9Xaug35M')),
  pop('beautiful', 'Beautiful Things', 'Benson Boone', 2, '🌅', '조용히 시작해서 폭발하는 후렴', 'Oa_RSwwpPaA'),
  pop('hottogo', 'HOT TO GO!', 'Chappell Roan', 2, '💃', '응원 박수 같은 쉬운 비트', 'xaPNR-_Cfn0'),
  pop('espresso', 'Espresso', 'Sabrina Carpenter', 1, '☕', '느긋하고 일정한 그루브', 'eVli-tstM5E'),
  // ── 밴드 곡 (2026-12-01 추가). videoId는 유튜브 검색 → oEmbed로 공식 채널(JYP · 밴드 공식 · VEVO · 레이블) 확인.
  //   최신 곡 먼저. 난이도 · 한 줄 설명은 대략.
  kb('day6-insideout', 'INSIDE OUT', 'DAY6', 3, '🔄', '10주년 타이틀 · 달리는 밴드 드럼', '-N-pmPKS-bE'),
  kb('day6-dreambus', '꿈의 버스', 'DAY6', 2, '🚌', '경쾌한 밴드 8비트', 'hZ6pts6e8dI'),
  kb('day6-meltdown', '녹아내려요', 'DAY6', 2, '🫠', '시원한 밴드 팝 록', 'yss4rIrHl6o'),
  kb('qwer-dear', '눈물참기', 'QWER', 3, '💧', '빠른 걸밴드 록', 'pifz9JH1Re8'),
  kb('qwer-fakeidol', '가짜 아이돌', 'QWER', 3, '🎭', '펑크 록 · 강한 스네어', 'JFGRPgYeu38'),
  kb('xh-beautifullife', 'Beautiful Life', 'Xdinary Heroes', 4, '🌈', '록 밴드 · 필인 많음', '9iV-RmWapk8'),
  kb('xh-icu', 'ICU', 'Xdinary Heroes', 4, '🚑', '센 록 드럼 · 어려움', 'L4rOBdjcwLc'),
  kb('xh-littlethings', 'Little Things', 'Xdinary Heroes', 3, '🧸', '팝 펑크 질주', 'UV83lM3UYTw'),
  kb('silicagel-nopain', 'NO PAIN', '실리카겔', 3, '🩹', '인디 록 · 묵직한 후렴', 'JaIMSzE5yLA'),
  kb('hanroro-landing', '사랑하게 될 거야', '한로로', 2, '🛬', '청량한 인디 록', 'h0KIWaUEIgQ'),
  kb('lucy-haze', '아지랑이', 'LUCY', 2, '🌫️', '밴드 팝 · 바이올린', 'uSW1iY2iacc'),
  kb('lucy-flowering', '개화', 'LUCY', 2, '🌼', '밝은 밴드 팝', '2-P-NIiLiQc'),
  kb('nflying-bluemoon', 'Blue Moon', 'N.Flying', 2, '🌙', '시원한 팝 록', '_8SnRN0114k'),
  kb('cnblue-sleepless', '그리운건 그대일까 그때일까', 'CNBLUE', 2, '🌃', '밴드 팝 록', 'ai2Afs604_w'),
  kb('rose-sorry', 'Sorry', 'The Rose', 2, '🥀', '록 발라드 → 터지는 후렴', 'B-cKxO0m8g4'),
  wb('turnstile-neverenough', 'NEVER ENOUGH', 'Turnstile', 3, '🌀', '2025 · 하드코어 밴드의 시원한 록', 'Nfk1Su1Q8SI'),
  wb('sleeptoken-emergence', 'Emergence', 'Sleep Token', 4, '🕯️', '2025 · 메탈 · 필인 많음 · 어려움', 'JJpFTUP6fIo'),
  wb('sleeptoken-caramel', 'Caramel', 'Sleep Token', 3, '🍮', '2025 · 묵직한 메탈 그루브', '4iSvoQNfrrk'),
  wb('lp-upfromthebottom', 'Up From The Bottom', 'Linkin Park', 3, '⬆️', '2025 · 강한 록 비트', '97Mj6pXYMd8'),
  wb('lp-twofaced', 'Two Faced', 'Linkin Park', 3, '🎭', '2025 · 옛 린킨파크 느낌', 'kivUsDGWojU'),
  wb('lp-heavycrown', 'Heavy Is The Crown', 'Linkin Park', 4, '👑', '롤드컵 곡 · 빠르고 셈', '5FrhtahQiRc'),
  wb('top-contract', 'The Contract', 'Twenty One Pilots', 3, '📜', '2025 · 드럼이 앞에 나오는 곡', 'QZfH7cFp3Ys'),
  wb('ghost-satanized', 'Satanized', 'Ghost', 3, '🔥', '2025 · 웅장한 하드 록', 'mGR2M2mBJXU'),
  wb('yungblud-zombie', 'Zombie', 'YUNGBLUD', 2, '🧟', '2025 · 록 발라드 → 큰 후렴', 'Yv97b2oPk3w'),
  wb('greenday-dilemma', 'Dilemma', 'Green Day', 2, '💚', '2024 · 펑크 록 8비트', 'qAmulKjcHoo'),
  wb('badomens-justpretend', 'Just Pretend', 'Bad Omens', 3, '🎭', '잔잔 → 폭발하는 메탈', 'GLRFl26Q92s'),
  wb('spiritbox-softspine', 'Soft Spine', 'Spiritbox', 4, '🦴', '2024 · 센 메탈 · 어려움', '80VTmBAnTSE'),
  wb('bmth-koolaid', 'Kool-Aid', 'Bring Me The Horizon', 4, '🧃', '2024 · 메탈코어', 'Jq4NhAnnD0Q'),
  wb('warning-quemas', 'Qué Más Quieres', 'The Warning', 3, '🇲🇽', '2025 · 세 자매 밴드 · 드러머가 보컬', '1lfb-280MhU'),
  wb('maneskin-gossip', 'GOSSIP', 'Måneskin', 3, '🗣️', '록 밴드 그루브', 'XrsbfrFPATs'),
  wb('or-obsessed', 'obsessed', 'Olivia Rodrigo', 3, '😵', '팝 펑크 질주', 'QXcjPySjdJU'),
  wb('fontaines-starburster', 'Starburster', 'Fontaines D.C.', 3, '💥', '2024 · 힙한 포스트 펑크', 'KHocVRUlvkk'),
  wb('wetleg-mangetout', 'mangetout', 'Wet Leg', 2, '🫛', '2025 · 인디 록 · 쉬운 8비트', 'lbc6CcZTp5E'),
  wb('tldp-nothingmatters', 'Nothing Matters', 'The Last Dinner Party', 2, '🎻', '2024 · 인디 록', 'pETz4IMmeDU'),
  wb('royalblood-pull', 'Pull Me Through', 'Royal Blood', 3, '🎸', '2025 · 2인조 록 · 드럼 크게', 'O86BYcAHuD4'),
  wb('inhaler-yourhouse', 'Your House', 'Inhaler', 2, '🏠', '2025 · 댄스 록', 'Jl28cKHvjmA'),
  wb('djo-endofbeginning', 'End of Beginning', 'Djo', 1, '🌇', '2024 · 느긋한 인디 록 · 쉬움 (공식 비주얼라이저)', 'oXSw8DGjf5E'),
  wb('waterparks-funeral', 'FUNERAL GREY', 'Waterparks', 3, '🩶', '팝 펑크', 'ba2okkUpL5I'),
];
