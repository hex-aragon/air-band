// 3D 오케스트라 (three.js): 지휘대에서 본 공연장. 내 지휘에 맞춰 단원들이 실제로 연주한다.
//
// [한눈에 보기]
//   지휘 화면(main.ts)이 매 프레임 update()로 "지금 박 · 템포 · 셈여림 · 겨눈 쪽 · 파트별 마지막 음 시각"을 넘긴다.
//   무대: 따뜻한 나무 무대 · 계단 단 · 나무 반사벽 · 무대 뒤 어두운 객석(관객 실루엣) · 천장 조명 빛줄기 · 먼지
//   배치(실제 오케스트라처럼 반원): 왼쪽 앞 제1바이올린 · 왼쪽 뒤 제2바이올린, 가운데 오른쪽 비올라 · 오른쪽 앞 첼로,
//     오른쪽 뒤 콘트라베이스, 가운데 뒤 단 위 목관(플루트 · 오보에 · 클라리넷 · 바순), 왼쪽 뒤 호른,
//     맨 뒤 트럼펫 · 트롬본 · 팀파니, 피아노가 있는 곡이면 오른쪽에 그랜드 피아노
//   단원 동작 (orchestra3d_rig.ts):
//     현악 : 활이 줄 위를 박마다 밀고 당김(마디 첫 박 = 내림활), 셈여림이 크면 활을 길게. 왼손 비브라토
//     목관 : 소리 날 때 악기를 입에 대고, 볼이 살짝 부풀고 몸이 흔들림
//     금관 : 세게(forte) 지휘하면 나팔을 듦(벨 업). 트롬본은 음마다 슬라이드가 움직임
//     팀파니 : 음마다 번갈아 채로 내려침.  피아노 : 손이 건반 위에서 튐
//     지휘 박마다(ictus) 다 같이 고개를 끄덕이고 조명이 번쩍 — 세게 지휘할수록 크게
//     기다리는 중(박을 안 줄 때): 잠시 뒤 악기를 내리고 지휘자를 봄. 준비 박을 주면 다시 악기를 듦
//   겨눈 곳: 따라다니는 조명(팔로 스폿)이 그 자리를 비추고, 그쪽 단원들이 지휘자를 올려다본다.
//
// [설명] 성능: 같은 모양은 InstancedMesh 하나로 그려서(단원 40여 명 → 그리기 호출 약 60번) 노트북 60fps.
//   화질 단계 high(그림자 2048 + 빛 번짐) → mid(그림자 1024) → low(그림자 · 먼지 없음, 해상도 1배).
//   처음 몇 초 동안 프레임이 느리면 한 단계씩 낮춘다. 주소에 ?orch=high|mid|low 로 고정 가능.
//
// [main.ts에서 부를 수 있는 것 (모두 선택)]
//   orch.ictus(strength 0~1)          지휘 박이 들어온 순간 → 단원 반응 · 조명 번쩍 (안 부르면 박 숫자가 바뀔 때 자동)
//   orch.setMeter(beatsPerBar, anacrusis)  마디 박 수 · 못갖춘마디 → 활 방향(마디 첫 박 = 내림활)
//   update({..., aimDeg, state})       aimDeg = 겨눈 좌우 각도(+ 왼쪽), state = 'waiting' | 'playing' | 'holding' | 'done'

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Part } from './score';
import { geos, keysTexture } from './orchestra3d_geo';
import { PartLib, animate, buildMusician, makeMaterials, type AnimCtx, type Kind, type Musician } from './orchestra3d_rig';
import { CENTER, aimBeam, buildHall, polar, RISERS, type Hall } from './orchestra3d_hall';

/** 매 프레임 넘겨받는 연주 상태 */
export interface OrchestraFrame {
  /** 오디오 시각 (초) */
  nowA: number;
  /** 지금 박 (소수). 시작 전이면 NaN 또는 음수 */
  beat: number;
  /** 1박 길이 (초) */
  spb: number;
  /** 연주 중인지 (기다리는 중 · 끝 · 시작 전이면 false) */
  playing: boolean;
  /** 셈여림 0~1 */
  level: number;
  /** 겨눈 쪽: 1 왼쪽(현악) · -1 오른쪽(관악) · 0 가운데 */
  bias: number;
  /** 파트 id → 마지막 음이 시작된 오디오 시각 */
  lastPlayed: Map<string, number>;
  /** (선택) 겨눈 좌우 각도(도, + 왼쪽). 주면 조명이 그 자리를 따라감 */
  aimDeg?: number;
  /** (선택) 템포 시계 상태 */
  state?: 'waiting' | 'playing' | 'holding' | 'done';
}

type Tier = 'high' | 'mid' | 'low';

/** 자리표: 섹션 · 악기 · 각도(+ 왼쪽) · 반지름 · 높이 */
interface Seat {
  sec: string;
  kind: Kind;
  ang: number;
  r: number;
  y: number;
}

const ry = (i: number): number => RISERS[i][1];
const SEATS: Seat[] = [
  // 앞줄 (r 2.0)
  ...[70, 54, 38, 22].map((ang) => ({ sec: 'v1', kind: 'violin' as Kind, ang, r: 2.2, y: 0 })),
  ...[-22, -38].map((ang) => ({ sec: 'va', kind: 'viola' as Kind, ang, r: 2.2, y: 0 })),
  ...[-54, -70].map((ang) => ({ sec: 'vc', kind: 'cello' as Kind, ang, r: 2.25, y: 0 })),
  // 둘째 줄 (r 2.9)
  ...[74, 62, 50, 38].map((ang) => ({ sec: 'v1', kind: 'violin' as Kind, ang, r: 3.1, y: 0 })),
  ...[25, 13].map((ang) => ({ sec: 'v2', kind: 'violin' as Kind, ang, r: 3.1, y: 0 })),
  ...[-13, -25, -37].map((ang) => ({ sec: 'va', kind: 'viola' as Kind, ang, r: 3.1, y: 0 })),
  ...[-50, -62, -74].map((ang) => ({ sec: 'vc', kind: 'cello' as Kind, ang, r: 3.15, y: 0 })),
  // 셋째 줄 (r 3.75): 제2바이올린 · 콘트라베이스
  ...[70, 60, 50, 41].map((ang) => ({ sec: 'v2', kind: 'violin' as Kind, ang, r: 3.95, y: 0 })),
  ...[-50, -60, -70].map((ang) => ({ sec: 'cb', kind: 'bass' as Kind, ang, r: 4.15, y: 0 })),
  // 단 1: 플루트 · 오보에
  ...[13, 5].map((ang) => ({ sec: 'fl', kind: 'flute' as Kind, ang, r: 4.45, y: ry(0) })),
  ...[-5, -13].map((ang) => ({ sec: 'ob', kind: 'oboe' as Kind, ang, r: 4.45, y: ry(0) })),
  // 단 2: 클라리넷 · 바순 · 호른
  ...[11, 4].map((ang) => ({ sec: 'cl', kind: 'clarinet' as Kind, ang, r: 5.25, y: ry(1) })),
  ...[-4, -11].map((ang) => ({ sec: 'bn', kind: 'bassoon' as Kind, ang, r: 5.25, y: ry(1) })),
  ...[34, 28, 22, 16].map((ang) => ({ sec: 'hn', kind: 'horn' as Kind, ang, r: 5.25, y: ry(1) })),
  // 단 3: 트럼펫 · 트롬본 · 팀파니
  ...[9, 3].map((ang) => ({ sec: 'tp', kind: 'trumpet' as Kind, ang, r: 6.15, y: ry(2) })),
  ...[-4, -10].map((ang) => ({ sec: 'tb', kind: 'trombone' as Kind, ang, r: 6.15, y: ry(2) })),
  { sec: 'timp', kind: 'timpani', ang: 30, r: 6.25, y: ry(2) },
];

/** 섹션 → 소리 파트. 같은 소리를 함께 내는 섹션이 많다(예: 플루트 · 클라리넷은 오보에 파트를 따라 연주) */
interface SecMap {
  part: string | null;
  /** 세게(forte)일 때만 연주 (트럼펫 · 트롬본) */
  forteOnly?: boolean;
}

export function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export class Orchestra3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(52, 1, 0.1, 80);
  private hall: Hall;
  private lib = new PartLib();
  private rig = new THREE.Group();
  private musicians: Musician[] = [];
  private key: THREE.DirectionalLight;
  private spots: { light: THREE.SpotLight; beam: THREE.Mesh; base: number; ang: number; r: number; group: 'strings' | 'winds' | 'all' }[] = [];
  private follow: { light: THREE.SpotLight; beam: THREE.Mesh; target: THREE.Vector3; amount: number };
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private tier: Tier;
  private tierFixed: boolean;
  private w = 1;
  private h = 1;
  private running = true;
  private portrait = false;
  // 시간 · 박
  private lastT = performance.now() / 1000;
  private lastBeat = 0;
  private lastBeatInt = -Infinity;
  private beatsPerBar = 4;
  private anacrusis = 0;
  private nodAt = -10;
  private nodAmp = 0;
  private extIctusAt = -10;
  private waitSince = -1;
  private alertUntil = -10;
  private aimSmooth = 0;
  private hlGroup: 'strings' | 'winds' | null = null;
  // 프레임 측정
  private frames: number[] = [];
  private calls = 0;
  private tris = 0;
  private fpsNow = 0;
  private rnd = mulberry(20261201);
  /** (디버그) 카메라 고정: 위치 · 보는 점 */
  debugCam: { pos: [number, number, number]; look: [number, number, number] } | null = null;
  /** (디버그) aimDeg를 안 넘겨줄 때 대신 쓸 겨눈 각도 */
  debugAimDeg: number | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const q = new URLSearchParams(location.search).get('orch');
    this.tierFixed = q === 'high' || q === 'mid' || q === 'low';
    const coarse = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
    this.tier = this.tierFixed ? (q as Tier) : coarse ? 'mid' : 'high';

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const bg = new THREE.Color(0x0a0705);
    this.scene.background = bg;
    this.scene.fog = new THREE.FogExp2(0x0a0705, 0.045);

    // 금관 · 니스 칠에 비치는 은은한 주변 반사 (한 번만 계산)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    // 조명: 은은한 전체 + 앞 위에서 따뜻한 주 조명(그림자) + 섹션별 스폿 + 겨눈 곳을 따라가는 스폿
    this.scene.add(new THREE.HemisphereLight(0xffe6c8, 0x1a0f08, 0.35));
    this.key = new THREE.DirectionalLight(0xffe2bf, 1.5);
    this.key.position.set(1.8, 10, CENTER.z + 3);
    this.key.target.position.set(0, 0, -1);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    Object.assign(this.key.shadow.camera, { left: -8, right: 8, top: 7, bottom: -6, near: 2, far: 22 });
    this.scene.add(this.key, this.key.target);

    this.hall = buildHall(this.tier === 'low');
    this.scene.add(this.hall.group);
    // 섹션 조명: 왼쪽 현악 · 오른쪽 현악 · 목관 · 금관/타악
    const sec: [number, number, number, 'strings' | 'winds'][] = [
      [50, 2.7, 0xffd6a6, 'strings'],
      [-45, 2.7, 0xffd6a6, 'strings'],
      [0, 4.9, 0xfff0d8, 'winds'],
      [28, 5.7, 0xffe0b8, 'winds'],
    ];
    sec.forEach(([ang, r, color, group], i) => {
      const light = new THREE.SpotLight(color, 0, 16, 0.42, 0.75, 1.3);
      const to = polar(ang, r, 0);
      const from = polar(ang * 0.8, r * 0.75, 8.5);
      light.position.copy(from);
      light.target.position.copy(to);
      this.scene.add(light, light.target);
      const beam = this.hall.beams[i];
      aimBeam(beam, from, to, 2.0);
      this.spots.push({ light, beam, base: 26, ang, r, group });
    });
    const fl = new THREE.SpotLight(0xfff4e6, 0, 18, 0.2, 0.55, 1.2);
    fl.position.set(0, 9, CENTER.z + 1);
    this.scene.add(fl, fl.target);
    this.follow = { light: fl, beam: this.hall.beams[4], target: polar(0, 3, 0), amount: 0 };

    this.defineShapes();
    this.scene.add(this.lib.group);

    this.applyTier();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    if (new URLSearchParams(location.search).has('orch') || new URLSearchParams(location.search).has('debug')) (window as unknown as { __orch3d: Orchestra3D }).__orch3d = this;
  }

  /** 화질 정보 (디버그) */
  get stats(): { fps: number; tier: Tier; musicians: number; drawCalls: number; triangles: number } {
    return { fps: Math.round(this.fpsNow), tier: this.tier, musicians: this.musicians.length, drawCalls: this.calls, triangles: this.tris };
  }

  private defineShapes(): void {
    const G = geos();
    const M = makeMaterials();
    const keysMat = new THREE.MeshStandardMaterial({ map: keysTexture(), roughness: 0.4 });
    const L = this.lib;
    L.define('torso', G.torso, M.suit);
    L.define('shirt', G.shirt, M.shirt, false);
    L.define('neck', G.neck, M.skin);
    L.define('head', G.head, M.skin);
    L.define('face', G.face, M.ebony, false);
    L.define('hair', G.hair, M.hair);
    L.define('longHair', G.longHair, M.hair);
    L.define('upperArm', G.upperArm, M.suit);
    L.define('foreArm', G.foreArm, M.suit);
    L.define('hand', G.hand, M.skin);
    L.define('thigh', G.thigh, M.suit);
    L.define('shin', G.shin, M.suit);
    L.define('shoe', G.shoe, M.ebony);
    L.define('chair', G.chair, M.chair);
    L.define('stool', G.stool, M.chair);
    L.define('bench', G.bench, M.pianoBlack);
    L.define('stand', G.stand, M.stand);
    L.define('paper', G.paper, M.paper, false);
    L.define('lamp', G.lamp, M.lamp, false);
    L.define('fiddle', G.fiddle, M.varnish);
    L.define('fiddleDark', G.fiddle, M.darkVarnish);
    L.define('fiddleNeck', G.fiddleNeck, M.ebony);
    L.define('fiddleStrings', G.fiddleStrings, M.strings, false);
    L.define('endpin', G.endpin, M.silver, false);
    L.define('bowStick', G.bowStick, M.bowStick, false);
    L.define('bowHair', G.bowHair, M.bowHair, false);
    L.define('horn', G.horn, M.brass);
    L.define('trumpet', G.trumpet, M.brass);
    L.define('tromboneBody', G.tromboneBody, M.brass);
    L.define('tromboneSlide', G.tromboneSlide, M.brass);
    L.define('oboe', G.oboe, M.blackWood);
    L.define('clarinet', G.clarinet, M.blackWood);
    L.define('flute', G.flute, M.silver);
    L.define('bassoon', G.bassoon, M.darkVarnish);
    L.define('keysSilver', G.keysSilver, M.silver, false);
    L.define('kettle', G.kettle, M.copper);
    L.define('drumHead', G.drumHead, M.drumHead);
    L.define('mallet', G.mallet, M.bowStick, false);
    L.define('malletHead', G.malletHead, M.shirt, false);
    L.define('pianoCase', G.pianoCase, M.pianoBlack);
    L.define('pianoLid', G.pianoLid, M.pianoBlack);
    L.define('pianoKeys', G.pianoKeys, keysMat, false);
  }

  /** 곡이 바뀌면 단원을 새로 앉힌다 (파트에 따라 누가 연주하고 누가 쉬는지 정함) */
  setParts(parts: Part[]): void {
    this.lib.reset();
    for (const m of this.musicians) this.rig.remove(m.root);
    this.musicians = [];
    this.rnd = mulberry(20261201);
    const map = sectionMap(parts);
    const conductor = new THREE.Vector3(CENTER.x, 2.0, CENTER.z);
    const stands = new THREE.Group();
    this.rig.add(stands);
    const seats = [...SEATS];
    if (map.pno.part) seats.push({ sec: 'pno', kind: 'piano', ang: -42, r: 3.55, y: 0 });
    for (const s of seats) {
      const sm = map[s.sec] ?? { part: null };
      const pos = polar(s.ang, s.r, s.y);
      const group: 'strings' | 'winds' = ['v1', 'v2', 'va', 'vc', 'cb'].includes(s.sec) ? 'strings' : 'winds';
      const m = buildMusician(this.lib, s.kind, sm.part, group, pos, s.ang, conductor, this.rig, this.rnd);
      (m as Musician & { forteOnly?: boolean }).forteOnly = sm.forteOnly;
      this.musicians.push(m);
    }
    // 보면대: 현악은 두 사람이 하나(같은 줄 이웃끼리), 나머지는 한 사람에 하나
    const strings = seats.map((s, i) => ({ s, m: this.musicians[i] }));
    const used = new Set<number>();
    strings.forEach(({ s, m }, i) => {
      if (used.has(i) || s.kind === 'piano' || s.kind === 'timpani') return;
      let pos = m.root.position.clone();
      if (['violin', 'viola', 'cello'].includes(s.kind)) {
        const j = strings.findIndex((o, k) => k > i && !used.has(k) && o.s.sec === s.sec && o.s.r === s.r);
        if (j > 0 && Math.abs(strings[j].s.ang - s.ang) < 18) {
          used.add(j);
          pos = pos.add(strings[j].m.root.position).multiplyScalar(0.5);
        }
      }
      used.add(i);
      const b = new THREE.Object3D();
      // 보면대는 연주자 앞(지휘자 쪽)으로 0.62m, 판이 연주자를 봄
      const toC = new THREE.Vector3(CENTER.x - pos.x, 0, CENTER.z - pos.z).normalize();
      const dist = s.kind === 'cello' || s.kind === 'bass' ? 0.85 : 0.68;
      b.position.copy(pos).addScaledVector(toC, dist);
      b.lookAt(pos.x, b.position.y, pos.z); // +Z가 연주자 쪽
      b.rotateY(Math.PI); // 판 앞면(-Z)이 연주자 쪽
      if (s.kind === 'bass') b.position.y += 0.12;
      stands.add(b);
      this.lib.add('stand', b, s.kind === 'bass' ? new THREE.Matrix4().makeScale(1, 1.12, 1) : null);
      this.lib.add('paper', b, s.kind === 'bass' ? new THREE.Matrix4().makeScale(1, 1.12, 1) : null);
      this.lib.add('lamp', b, s.kind === 'bass' ? new THREE.Matrix4().makeScale(1, 1.12, 1) : null);
    });
    this.rig.updateMatrixWorld(true);
    this.lib.build(this.tier !== 'low');
  }

  /** (선택) 마디 박 수 · 못갖춘마디 박 수 → 활 방향 (마디 첫 박 = 내림활) */
  setMeter(beatsPerBar: number, anacrusis = 0): void {
    this.beatsPerBar = Math.max(1, Math.round(beatsPerBar));
    this.anacrusis = anacrusis;
  }

  /** (선택) 지휘 박이 들어온 순간. strength 0~1 (박 크기) */
  ictus(strength = 0.6): void {
    const t = performance.now() / 1000;
    this.extIctusAt = t;
    this.pulse(t, Math.min(1, Math.max(0.15, strength)));
    // 기다리는 중에 박을 주면 = 준비 박 → 악기를 든다
    this.alertUntil = t + 2.6;
  }

  private pulse(t: number, s: number): void {
    this.nodAt = t;
    this.nodAmp = s;
    // 몇 명은 지휘자를 흘끗 봄
    for (const m of this.musicians) if (this.rnd() < 0.3) (m as Musician & { glance?: number }).glance = t + 0.5 + this.rnd() * 0.5;
  }

  private applyTier(): void {
    const dpr = window.devicePixelRatio || 1;
    const shadows = this.tier !== 'low';
    this.renderer.setPixelRatio(this.tier === 'high' ? Math.min(dpr, 1.75) : this.tier === 'mid' ? Math.min(dpr, 1.25) : Math.min(dpr, 1));
    this.key.castShadow = shadows;
    const size = this.tier === 'high' ? 2048 : 1024;
    if (this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.lib.setShadows(shadows);
    if (this.hall.dust) this.hall.dust.visible = this.tier !== 'low';
    if (this.tier === 'high') {
      if (!this.composer) {
        this.composer = new EffectComposer(this.renderer);
        this.composer.addPass(new RenderPass(this.scene, this.camera));
        this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.55, 0.86);
        this.composer.addPass(this.bloom);
        this.composer.addPass(new OutputPass());
      }
    } else if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloom = null;
    }
    this.resize(true);
  }

  private resize(force = false): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    if (!force && r.width === this.w && r.height === this.h) return;
    this.w = r.width;
    this.h = r.height;
    this.renderer.setSize(this.w, this.h, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(this.w, this.h);
      // 빛 번짐은 반 해상도로 (가볍게)
      this.bloom?.resolution.set(this.w / 2, this.h / 2);
    }
    const aspect = this.w / this.h;
    this.camera.aspect = aspect;
    this.portrait = aspect < 1;
    // 세로 화면(폰)이면 더 높이 · 뒤로 물러나 오케스트라가 다 보이게
    this.camera.fov = this.portrait ? 64 : aspect < 1.4 ? 58 : 52;
    this.camera.updateProjectionMatrix();
  }

  stop(): void {
    this.running = false;
  }

  /** 매 프레임: 연주 상태에 맞춰 단원을 움직이고 그린다 */
  update(f: OrchestraFrame): void {
    if (!this.running || this.canvas.hidden || document.hidden) return;
    this.resize();
    const t = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, t - this.lastT));
    this.lastT = t;
    this.measure(dt);

    const finite = Number.isFinite(f.beat) && f.beat > -1e6;
    const beat = finite ? f.beat : this.lastBeat;
    if (finite) this.lastBeat = beat;
    const playing = f.playing;
    const level = Math.min(1, Math.max(0, f.level));

    // 박 숫자가 바뀌면 = 박 (main.ts가 ictus()를 부르면 그쪽을 씀)
    const bi = Math.floor(beat);
    if (playing && finite && bi !== this.lastBeatInt) {
      if (this.lastBeatInt > -Infinity && t - this.extIctusAt > 2.5) this.pulse(t, 0.3 + 0.6 * level);
      this.lastBeatInt = bi;
    }
    if (!playing) this.lastBeatInt = finite ? bi : -Infinity;
    const age = t - this.nodAt;
    const nod = age < 0.45 ? Math.sin((age / 0.45) * Math.PI) * this.nodAmp : 0;
    const flash = age < 1.2 ? Math.exp(-age / 0.22) * this.nodAmp : 0;

    // 기다림: 1.2초 넘게 박이 없으면 악기를 내림. 준비 박(ictus)을 받으면 듦
    if (playing) this.waitSince = -1;
    else if (this.waitSince < 0) this.waitSince = t;
    const waited = playing ? 0 : t - this.waitSince;
    const alert = t < this.alertUntil;

    // 겨눈 곳 → 강조
    const aimIn = f.aimDeg ?? this.debugAimDeg ?? undefined;
    const aimGiven = typeof aimIn === 'number' && Number.isFinite(aimIn);
    if (aimGiven) this.aimSmooth += ((aimIn as number) - this.aimSmooth) * (1 - Math.exp(-dt * 8));
    this.hlGroup = f.bias > 0 ? 'strings' : f.bias < 0 ? 'winds' : null;
    const aimOn = aimGiven ? Math.abs(this.aimSmooth) > 6 || f.bias !== 0 : this.hlGroup !== null;

    const ctx: AnimCtx = { t, dt, beat, spb: f.spb, playing, level, bowU: this.bowU(beat, playing), nod };
    // 처음부터 다시 하면(마지막 음 기록이 비면) 음 세기도 처음으로
    if (f.lastPlayed.size === 0)
      for (const m of this.musicians) {
        m.noteCount = 0;
        m.lastNote = -Infinity;
      }
    const started = this.musicians.some((m) => m.noteCount > 0);
    const hlCenter = new THREE.Vector3();
    let hlSum = 0;
    for (const m of this.musicians) {
      const ext = m as Musician & { forteOnly?: boolean; glance?: number };
      // 새 음 감지
      const last = m.part ? f.lastPlayed.get(m.part) ?? -Infinity : -Infinity;
      const playsNow = !ext.forteOnly || level > 0.62;
      if (last > m.lastNote) {
        m.lastNote = last;
        if (playsNow) {
          m.noteCount++;
          m.noteAt = t + (last - f.nowA);
          m.hitHand = -m.hitHand;
          if (m.slide) m.slideT = 0.02 + this.rnd() * 0.3;
        }
      }
      const since = f.nowA - last;
      const hold = m.group === 'strings' ? Math.max(0.7, f.spb * 1.8) : Math.max(0.45, f.spb * 1.3);
      const sounding = playing && playsNow && since > -0.15 && since < hold;
      m.act += ((sounding ? 1 : 0) - m.act) * (1 - Math.exp(-dt * 7));
      // 악기를 드는지
      let ready = 0;
      if (m.part && playsNow) {
        const always = m.group === 'strings' || m.kind === 'timpani' || m.kind === 'piano';
        const recent = since < f.spb * 8 + 0.3;
        if (playing) {
          // 관악: 최근 8박 안에 불었으면 든 채로, 오래 쉬면 내림. 곡 첫머리(아직 한 음도 안 냄)는 든 채로 기다림
          ready = always || recent || (m.noteCount === 0 && beat < 6 && m.ready > 0.5) ? 1 : 0;
        } else if (alert) {
          // 준비 박: 곡 시작 전이면 모두, 중간이면 현악 · 최근에 분 관악이 악기를 듦
          ready = always || recent || !started ? 1 : 0;
        } else ready = waited < 1.2 ? (m.ready > 0.5 ? 1 : 0) : 0;
      }
      m.readyT = ready;
      // 세게 → 벨 업
      const ft = playing && m.act > 0.3 ? Math.min(1, Math.max(0, (level - 0.55) / 0.3)) : 0;
      m.forte += (ft - m.forte) * (1 - Math.exp(-dt * 3));
      // 강조 (겨눈 곳)
      let hl = 0;
      if (aimGiven && aimOn) hl = Math.max(0, 1 - Math.abs(m.angle - this.aimSmooth) / 20);
      else if (!aimGiven && this.hlGroup) hl = m.group === this.hlGroup ? 1 : 0;
      m.hl += (hl - m.hl) * (1 - Math.exp(-dt * 5));
      if (m.hl > 0.3) {
        hlCenter.add(m.root.position);
        hlSum++;
      }
      // 시선: 연주 중엔 주로 악보, 강조되면 · 기다리면 · 흘끗 보면 지휘자
      const glancing = (ext.glance ?? 0) > t;
      m.lookT = !playing ? (alert || waited > 0.4 ? 1 : 0.7) : Math.min(1, 0.12 + 0.85 * m.hl + (glancing ? 0.7 : 0));
      animate(m, ctx);
    }

    // 조명: 섹션 스폿은 셈여림 · 박에 맞춰 숨쉬고, 겨눈 쪽은 더 밝게
    for (const s of this.spots) {
      const boost = !aimGiven && this.hlGroup ? (s.group === this.hlGroup ? 1.9 : 0.35) : aimGiven && aimOn ? 0.55 + 1.1 * Math.max(0, 1 - Math.abs(s.ang - this.aimSmooth) / 40) : 1;
      const tgt = s.base * (0.55 + 0.6 * level) * boost * (playing ? 1 : 0.75) * (1 + 0.45 * flash);
      s.light.intensity += (tgt - s.light.intensity) * (1 - Math.exp(-dt * 6));
      (s.beam.material as THREE.MeshBasicMaterial).opacity = 0.025 + s.light.intensity * 0.0011;
    }
    // 따라다니는 스폿
    const fw = this.follow;
    const want = aimOn ? 1 : 0;
    fw.amount += (want - fw.amount) * (1 - Math.exp(-dt * 4));
    if (hlSum > 0) fw.target.lerp(hlCenter.multiplyScalar(1 / hlSum).setY(0.6), 1 - Math.exp(-dt * 6));
    fw.light.target.position.copy(fw.target);
    fw.light.intensity = fw.amount * (30 + 18 * level) * (1 + 0.5 * flash);
    const fromF = fw.light.position;
    aimBeam(fw.beam, fromF, fw.target, 1.0);
    (fw.beam.material as THREE.MeshBasicMaterial).opacity = fw.amount * (0.05 + 0.04 * flash);
    // 겨눈 곳이 있으면 전체 조명을 조금 낮춰 그쪽이 도드라지게
    this.key.intensity = (1.2 + 0.5 * level + 0.25 * flash) * (1 - 0.3 * fw.amount);

    // 카메라: 지휘대 위 눈높이, 천천히 숨쉬듯 흔들리고 겨눈 쪽을 살짝 봄, 박마다 아주 조금 앞으로
    const aimLook = aimGiven ? this.aimSmooth : f.bias * 25;
    const look = new THREE.Vector3(-Math.sin((aimLook * Math.PI) / 180) * (this.portrait ? 0.4 : 0.9), 0.75, -1.2);
    if (this.portrait) this.camera.position.set(Math.sin(t * 0.13) * 0.08, 4.6 + Math.sin(t * 0.21) * 0.04, CENTER.z + 4.4 - nod * 0.05);
    else this.camera.position.set(Math.sin(t * 0.13) * 0.06, 2.55 + Math.sin(t * 0.21) * 0.03, CENTER.z + 1.25 - nod * 0.04);
    if (this.portrait) look.set(look.x, 0.4, -0.2);
    this.camera.lookAt(look);
    if (this.debugCam) {
      this.camera.position.set(...this.debugCam.pos);
      this.camera.lookAt(...this.debugCam.look);
    }
    this.hall.update(t);

    this.rig.updateMatrixWorld(true);
    this.lib.sync();
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.calls = this.renderer.info.render.calls;
    this.tris = this.renderer.info.render.triangles;
  }

  /** 활 위치 0~1: 마디 첫 박 = 내림활(손잡이 → 끝), 다음 박 올림활… 홀수 박 마디는 둘째 박부터 끝까지 한 번에 올림 */
  private bowU(beat: number, playing: boolean): number {
    if (!playing) return 0.5;
    const n = this.beatsPerBar;
    const pos = (((beat - this.anacrusis) % n) + n) % n;
    let down: boolean;
    let frac: number;
    if (n % 2 === 0 || n === 1) {
      const k = Math.floor(pos);
      down = k % 2 === 0;
      frac = pos - k;
    } else if (pos < 1) {
      down = true;
      frac = pos;
    } else {
      down = false;
      frac = (pos - 1) / (n - 1);
    }
    // 대부분 일정한 속도, 방향 바꿀 때만 살짝 느려짐
    const e = 0.65 * frac + 0.35 * (0.5 - 0.5 * Math.cos(Math.PI * frac));
    return down ? e : 1 - e;
  }

  /** 프레임 시간 → fps, 느리면 화질 한 단계 낮춤 */
  private measure(dt: number): void {
    this.frames.push(dt);
    if (this.frames.length < 90) return;
    const avg = this.frames.reduce((a, b) => a + b, 0) / this.frames.length;
    this.frames = [];
    this.fpsNow = 1 / avg;
    if (this.tierFixed) return;
    if (avg > 1 / 38 && this.tier !== 'low') {
      this.tier = this.tier === 'high' ? 'mid' : 'low';
      this.applyTier();
    }
  }
}

/** 곡의 파트 → 섹션별 소리 파트 */
function sectionMap(parts: Part[]): Record<string, SecMap> {
  const by = (inst: string): Part[] => parts.filter((p) => p.instrument === inst);
  const vn = by('violin');
  const ens = by('string_ensemble_1')[0];
  const vc = by('cello')[0];
  const cb = by('contrabass')[0];
  const ob = by('oboe')[0];
  const hn = by('french_horn');
  const timp = by('timpani')[0];
  const pno = by('acoustic_grand_piano')[0];
  const anyStr = parts.find((p) => p.group === 'strings');
  const anyWind = parts.find((p) => p.group === 'winds' && p.instrument !== 'timpani' && p.instrument !== 'acoustic_grand_piano');
  const id = (p: Part | undefined): string | null => p?.id ?? null;
  const v1 = vn[0] ?? ens ?? anyStr;
  const v2 = vn[1] ?? ens ?? v1;
  const wind = ob ?? anyWind;
  return {
    v1: { part: id(v1) },
    v2: { part: id(v2) },
    va: { part: id(ens ?? v2) },
    vc: { part: id(vc ?? cb ?? ens) },
    cb: { part: id(cb ?? vc) },
    ob: { part: id(ob) },
    // 플루트 · 클라리넷 · 바순은 오보에(없으면 다른 관악) 소리를 함께 낸다고 보고 같이 움직임
    fl: { part: id(wind) },
    cl: { part: id(wind) },
    bn: { part: id(ob ?? (hn[0] ? undefined : anyWind)) },
    hn: { part: id(hn[0]) },
    tp: { part: id(hn[0]), forteOnly: true },
    tb: { part: id(hn[1] ?? hn[0]), forteOnly: true },
    timp: { part: id(timp) },
    pno: { part: id(pno) },
  };
}

/** 같은 곡이면 늘 같은 얼굴 · 머리색이 나오도록 고정 씨앗 난수 */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
