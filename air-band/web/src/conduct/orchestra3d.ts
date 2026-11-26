// 3D 오케스트라 (three.js): 지휘자 자리에서 본 무대. 내 지휘에 맞춰 단원들이 연주한다.
//
// [한눈에 보기]
//   지휘 화면(main.ts)이 매 프레임 update()로 "지금 박 · 템포 · 셈여림 · 왼쪽/오른쪽 강조 · 파트별 마지막 음 시각"을 넘긴다.
//     현악 : 활 든 팔이 박마다 왕복 (템포가 빠르면 빨리, 세게 지휘하면 크게)
//     호른 · 오보에 : 소리가 날 때 악기를 들어 올리고 몸을 흔든다
//     팀파니 : 음이 나는 순간 채로 내려친다
//     피아노 : 손이 건반 위에서 튄다
//   왼쪽을 겨누면 현악 쪽 조명이, 오른쪽을 겨누면 관악 · 타악 쪽 조명이 밝아진다 (소리 강조와 같은 쪽).
//   오케스트라가 기다리는 동안(박을 안 줄 때)은 활을 들고 멈춰 있다.
//
// [설명] 무대 배치: 카메라(지휘자)에서 보아 왼쪽 = 현악, 오른쪽 = 관악 · 타악 · 피아노.
//   파트 수 · 악기는 곡마다 다르다(score.parts). 악기 이름으로 단원 수 · 모양을 정한다.
//   단원은 상자 · 원기둥 · 구로 만든 단순한 인형이다 (가볍게, 폰에서도 돌게).

import * as THREE from 'three';
import type { Part } from './score';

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
}

type Kind = 'violin' | 'viola' | 'cello' | 'bass' | 'horn' | 'oboe' | 'timpani' | 'piano';

/** 악기 이름(사운드폰트) → 모양 · 단원 수 */
const KIND_OF: Record<string, { kind: Kind; count: number }> = {
  violin: { kind: 'violin', count: 6 },
  string_ensemble_1: { kind: 'viola', count: 5 },
  cello: { kind: 'cello', count: 4 },
  contrabass: { kind: 'bass', count: 2 },
  french_horn: { kind: 'horn', count: 3 },
  oboe: { kind: 'oboe', count: 2 },
  timpani: { kind: 'timpani', count: 1 },
  acoustic_grand_piano: { kind: 'piano', count: 1 },
};

interface Musician {
  part: string;
  kind: Kind;
  root: THREE.Group;
  body: THREE.Group;
  /** 활 · 채 · 손을 움직일 팔 */
  arm: THREE.Group;
  /** 악기 (관악: 들어 올림) */
  inst: THREE.Group;
  /** 사람마다 조금씩 다르게 움직이도록 */
  phase: number;
  strings: boolean;
  /** 부드럽게 따라가는 연주 세기 0~1 */
  act: number;
}

const DEG = Math.PI / 180;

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
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
  private musicians: Musician[] = [];
  private cast = new THREE.Group();
  private leftLight: THREE.SpotLight;
  private rightLight: THREE.SpotLight;
  private mats = {
    suit: new THREE.MeshStandardMaterial({ color: 0x15161b, roughness: 0.8 }),
    shirt: new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd9a88a, roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: 0x2a1d16, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x8a4a22, roughness: 0.45, metalness: 0.05 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x3b1f10, roughness: 0.5 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd6a73c, roughness: 0.25, metalness: 0.9 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xb06a3a, roughness: 0.3, metalness: 0.85 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.3, metalness: 0.2 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xcfd3da, roughness: 0.25, metalness: 0.9 }),
    bow: new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.6 }),
    chair: new THREE.MeshStandardMaterial({ color: 0x202126, roughness: 0.7 }),
    skinHead: new THREE.MeshStandardMaterial({ color: 0xece2cf, roughness: 0.6 }),
  };
  private w = 1;
  private h = 1;
  private running = true;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0x07080b);
    this.scene.fog = new THREE.Fog(0x07080b, 9, 22);

    // 지휘대에서 무대를 내려다보는 눈
    this.camera.position.set(0, 2.05, 3.3);
    this.camera.lookAt(0, 0.85, -1.6);

    // 조명: 은은한 전체 + 위에서 따뜻한 조명 + 왼쪽(현악) · 오른쪽(관악) 강조 조명
    this.scene.add(new THREE.HemisphereLight(0xfff2e0, 0x1a1410, 0.55));
    const key = new THREE.DirectionalLight(0xfff0dd, 1.6);
    key.position.set(1.5, 7, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 20 });
    this.scene.add(key);
    this.leftLight = this.spot(-3.2, 0xffd9a8);
    this.rightLight = this.spot(3.2, 0xc8dcff);

    this.buildStage();
    this.scene.add(this.cast);

    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private spot(x: number, color: number): THREE.SpotLight {
    const s = new THREE.SpotLight(color, 18, 14, 0.55, 0.6, 1.4);
    s.position.set(x, 6, 1.5);
    s.target.position.set(x * 0.8, 0, -2.2);
    this.scene.add(s, s.target);
    return s;
  }

  private buildStage(): void {
    // 나무 무대 (반원) + 앞 가장자리
    const floorTex = woodFloorTexture();
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(4, 4);
    // 바닥은 지휘대까지 덮도록 둥근 판 하나
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(8.2, 64),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, color: 0xb98a5c }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = 0.6;
    floor.receiveShadow = true;
    this.scene.add(floor);
    // 뒤쪽 단 (관악 · 타악용 계단)
    for (const [r, y] of [
      [4.9, 0.18],
      [6.0, 0.36],
    ] as const) {
      // [주의] CylinderGeometry의 각도 0 = +z(카메라 쪽). 무대 뒤(-z)는 π 근처
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(r + 1.2, r + 1.2, y, 64, 1, false, Math.PI - 1.2, 2.4), new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.6 }));
      riser.position.set(0, y / 2, 0.6);
      riser.receiveShadow = true;
      this.scene.add(riser);
    }
    // 뒷벽 (나무 반사판)
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 8.6, 6, 48, 1, true, Math.PI - 1.3, 2.6), new THREE.MeshStandardMaterial({ color: 0x4a2e1a, roughness: 0.7, side: THREE.BackSide }));
    wall.position.set(0, 3, 0.6);
    this.scene.add(wall);
    // 지휘대 (내 발 앞)
    const podium = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 0.9), this.mats.darkWood);
    podium.position.set(0, 0.12, 2.75);
    this.scene.add(podium);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.02, 0.45), this.mats.black);
    stand.position.set(0, 1.2, 2.25);
    stand.rotation.x = -0.6;
    this.scene.add(stand);
  }

  /** 곡이 바뀌면 단원을 새로 앉힌다 */
  setParts(parts: Part[]): void {
    for (const m of this.musicians) this.cast.remove(m.root);
    this.musicians = [];
    // 묶음마다 앉힐 사람 목록 (악기 순서 = 앞줄부터)
    const strings: { p: Part; kind: Kind }[] = [];
    const winds: { p: Part; kind: Kind }[] = [];
    for (const p of parts) {
      const k = KIND_OF[p.instrument] ?? { kind: p.group === 'strings' ? 'viola' : 'oboe', count: 2 };
      for (let i = 0; i < k.count; i++) (p.group === 'strings' ? strings : winds).push({ p, kind: k.kind });
    }
    this.seat(strings, -1);
    this.seat(winds, 1);
  }

  /**
   * 반원 줄에 앉히기. side -1 = 왼쪽(현악), 1 = 오른쪽.
   * 줄마다 반지름이 커지고(뒤로), 같은 악기는 붙어 앉는다. 팀파니는 맨 뒤 단, 피아노는 앞 오른쪽.
   */
  private seat(list: { p: Part; kind: Kind }[], side: number): void {
    const rows = [
      { r: 2.3, n: 5, y: 0 },
      { r: 3.3, n: 7, y: 0 },
      { r: 4.4, n: 8, y: 0 },
      { r: 5.4, n: 9, y: 0.18 },
    ];
    const special = list.filter((x) => x.kind === 'timpani' || x.kind === 'piano');
    const normal = list.filter((x) => !special.includes(x));
    let row = 0;
    let idx = 0;
    for (const it of normal) {
      if (idx >= rows[row].n) {
        row = Math.min(rows.length - 1, row + 1);
        idx = 0;
      }
      const R = rows[row];
      // 가운데(지휘자 정면)는 비우고 바깥으로: 각도 8° ~ 78°
      const a = (10 + (idx + 0.5) * (66 / R.n)) * DEG * side;
      this.addMusician(it.p, it.kind, new THREE.Vector3(Math.sin(a) * R.r, R.y, 0.6 - Math.cos(a) * R.r));
      idx++;
    }
    for (const it of special) {
      const pos = it.kind === 'timpani' ? new THREE.Vector3(1.6 * side, 0.36, -5.2) : new THREE.Vector3(3.3 * side, 0, -0.2);
      this.addMusician(it.p, it.kind, pos);
    }
  }

  private addMusician(part: Part, kind: Kind, pos: THREE.Vector3): void {
    const M = this.mats;
    const root = new THREE.Group();
    root.position.copy(pos);
    // 지휘자를 바라보게
    root.lookAt(new THREE.Vector3(0, pos.y, 2.6));
    const standing = kind === 'bass' || kind === 'timpani';
    const seatY = standing ? 0 : 0.45;

    if (!standing && kind !== 'piano') {
      const chair = box(0.42, 0.06, 0.42, M.chair);
      chair.position.set(0, 0.44, -0.05);
      const back = box(0.42, 0.45, 0.04, M.chair);
      back.position.set(0, 0.7, -0.26);
      root.add(chair, back);
      // 보면대
      const stand = new THREE.Group();
      const pole = cyl(0.012, 0.012, 1.0, M.black);
      pole.position.y = 0.5;
      const desk = box(0.42, 0.3, 0.015, M.black);
      desk.position.y = 1.05;
      desk.rotation.x = -0.35;
      stand.add(pole, desk);
      stand.position.set(0, 0, 0.55);
      root.add(stand);
    }

    const body = new THREE.Group();
    body.position.y = standing ? 0.85 : seatY + 0.05;
    // 몸통 · 셔츠 · 머리
    const torso = cyl(0.17, 0.2, 0.6, M.suit);
    torso.position.y = 0.3;
    const shirt = box(0.1, 0.4, 0.02, M.shirt);
    shirt.position.set(0, 0.36, 0.17);
    const head = sphere(0.11, M.skin);
    head.position.y = 0.73;
    const hair = sphere(0.115, M.hair);
    hair.position.set(0, 0.76, -0.02);
    hair.scale.set(1, 0.8, 1);
    body.add(torso, shirt, head, hair);
    if (standing) {
      const legs = cyl(0.14, 0.12, 0.85, M.suit);
      legs.position.y = -0.42;
      body.add(legs);
    } else {
      const thighs = box(0.32, 0.12, 0.38, M.suit);
      thighs.position.set(0, 0, 0.15);
      const shins = box(0.3, 0.45, 0.12, M.suit);
      shins.position.set(0, -0.22, 0.32);
      body.add(thighs, shins);
    }
    root.add(body);

    // 왼팔(악기 잡는 팔)은 고정, 오른팔(arm)을 움직인다
    const arm = new THREE.Group();
    arm.position.set(0.2, 0.55, 0.02);
    const upper = cyl(0.045, 0.04, 0.32, M.suit);
    upper.position.y = -0.15;
    const hand = sphere(0.045, M.skin);
    hand.position.y = -0.33;
    arm.add(upper, hand);
    body.add(arm);
    const leftArm = cyl(0.045, 0.04, 0.32, M.suit);
    leftArm.position.set(-0.2, 0.42, 0.1);
    leftArm.rotation.x = -0.9;
    body.add(leftArm);

    const inst = new THREE.Group();
    const strings = part.group === 'strings';
    switch (kind) {
      case 'violin':
      case 'viola': {
        // 턱 아래 바이올린 (왼쪽으로 뻗음) + 오른손 활
        const s = kind === 'viola' ? 1.12 : 1;
        const v = box(0.11 * s, 0.035, 0.3 * s, M.wood);
        v.position.set(-0.17, 0.6, 0.18);
        v.rotation.set(0.15, -0.9, 0.35);
        inst.add(v);
        const bow = cyl(0.006, 0.006, 0.6, M.bow);
        bow.rotation.z = Math.PI / 2;
        bow.position.set(-0.22, -0.33, 0.05);
        arm.add(bow);
        arm.rotation.set(-1.2, 0, 0.9);
        break;
      }
      case 'cello':
      case 'bass': {
        const big = kind === 'bass';
        const c = box(big ? 0.42 : 0.34, big ? 1.1 : 0.72, 0.16, M.wood);
        c.position.set(0, big ? -0.25 : 0.05, 0.3);
        c.rotation.x = -0.15;
        const neck = box(0.05, big ? 0.55 : 0.4, 0.04, M.darkWood);
        neck.position.set(0, big ? 0.55 : 0.6, 0.27);
        inst.add(c, neck);
        const bow = cyl(0.006, 0.006, 0.65, M.bow);
        bow.rotation.z = Math.PI / 2;
        bow.position.set(-0.25, -0.33, 0.05);
        arm.add(bow);
        arm.rotation.set(-0.9, 0, 0.5);
        break;
      }
      case 'horn': {
        const bell = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 10, 24), M.brass);
        bell.position.set(0.05, 0.45, 0.22);
        bell.rotation.y = Math.PI / 2;
        const flare = cyl(0.11, 0.03, 0.12, M.brass);
        flare.position.set(0.2, 0.42, 0.18);
        flare.rotation.z = Math.PI / 2;
        inst.add(bell, flare);
        arm.rotation.set(-1.0, 0, 0.3);
        break;
      }
      case 'oboe': {
        const o = cyl(0.015, 0.025, 0.55, M.black);
        o.position.set(0, 0.48, 0.3);
        o.rotation.x = 1.0;
        inst.add(o);
        arm.rotation.set(-1.0, 0, 0.4);
        break;
      }
      case 'timpani': {
        // 서 있는 연주자 앞 큰 북 두 개
        for (const [x, r] of [
          [-0.35, 0.33],
          [0.35, 0.29],
        ] as const) {
          const kettle = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.copper);
          kettle.position.set(x, 0.85, 0.55);
          const headM = cyl(r, r, 0.01, M.skinHead);
          headM.position.set(x, 0.855, 0.55);
          root.add(kettle, headM);
        }
        const mallet = cyl(0.008, 0.008, 0.35, M.darkWood);
        mallet.position.set(0, -0.45, 0.05);
        const ball = sphere(0.03, M.shirt);
        ball.position.set(0, -0.62, 0.05);
        arm.add(mallet, ball);
        arm.rotation.set(-1.1, 0, 0.2);
        break;
      }
      case 'piano': {
        const p = box(0.75, 0.3, 1.5, M.black);
        p.position.set(0.1, 0.85, 0.95);
        const lid = box(0.73, 0.02, 1.4, M.black);
        lid.position.set(0.35, 1.25, 0.95);
        lid.rotation.z = -0.6;
        const keys = box(0.7, 0.03, 0.15, M.shirt);
        keys.position.set(0.1, 0.78, 0.2);
        root.add(p, lid, keys);
        const bench = box(0.6, 0.08, 0.3, M.chair);
        bench.position.set(0, 0.45, -0.1);
        root.add(bench);
        arm.rotation.set(-1.3, 0, 0);
        break;
      }
    }
    body.add(inst);
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.cast.add(root);
    this.musicians.push({ part: part.id, kind, root, body, arm, inst, phase: Math.random() * Math.PI * 2, strings, act: 0 });
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.w = r.width;
    this.h = r.height;
    this.renderer.setSize(this.w, this.h, false);
    const aspect = this.w / this.h;
    this.camera.aspect = aspect;
    // 세로 화면(폰)이면 뒤로 물러나 오케스트라가 다 보이게
    this.camera.fov = aspect < 1 ? 72 : 50;
    this.camera.position.set(0, aspect < 1 ? 2.6 : 2.05, aspect < 1 ? 4.6 : 3.3);
    this.camera.lookAt(0, 0.85, -1.6);
    this.camera.updateProjectionMatrix();
  }

  stop(): void {
    this.running = false;
  }

  /** 매 프레임: 연주 상태에 맞춰 단원을 움직이고 그린다 */
  update(f: OrchestraFrame): void {
    if (!this.running || this.canvas.hidden || document.hidden) return;
    if (this.w < 2) this.resize();
    const now = performance.now() / 1000;
    const beat = Number.isFinite(f.beat) ? f.beat : 0;
    const lvl = 0.25 + 0.75 * f.level;
    for (const m of this.musicians) {
      const last = f.lastPlayed.get(m.part) ?? -Infinity;
      const since = f.nowA - last;
      // 음이 시작되고 잠깐 동안 "연주 중" (현악은 길게 이어지므로 1.2박 정도)
      const target = f.playing && since < Math.max(0.6, f.spb * 1.4) ? 1 : 0;
      m.act += (target - m.act) * 0.12;
      const sideBoost = m.strings ? 1 + 0.35 * Math.max(0, f.bias) : 1 + 0.35 * Math.max(0, -f.bias);
      const amp = m.act * lvl * sideBoost;
      // 몸: 박에 맞춰 살짝 흔들림 (연주 중일 때만 크게)
      m.body.rotation.z = Math.sin(beat * Math.PI + m.phase) * 0.04 * (0.3 + amp);
      m.body.rotation.x = 0.05 * amp * Math.sin(beat * Math.PI * 2 + m.phase);
      switch (m.kind) {
        case 'violin':
        case 'viola':
        case 'cello':
        case 'bass': {
          // 활: 박마다 한 번 왕복 (밀고 당기기). 기다리는 중이면 활을 든 채 멈춤
          const base = m.kind === 'violin' || m.kind === 'viola' ? 0.9 : 0.5;
          const stroke = Math.sin(beat * Math.PI) * 0.45 * amp;
          m.arm.rotation.z = base + stroke;
          m.arm.rotation.y = stroke * 0.4;
          break;
        }
        case 'horn':
        case 'oboe': {
          // 소리가 날 때 악기를 들어 올림
          m.inst.rotation.x = -0.25 * m.act;
          m.inst.position.y = 0.04 * m.act;
          m.arm.rotation.x = -1.0 - 0.3 * m.act;
          break;
        }
        case 'timpani': {
          // 음이 시작되는 순간 내려치고 다시 듦
          const k = since >= 0 && since < 0.25 ? Math.sin((since / 0.25) * Math.PI) : 0;
          const ready = f.playing ? 0.35 : 0.1;
          m.arm.rotation.x = -1.1 - ready + 0.55 * k * lvl;
          break;
        }
        case 'piano': {
          m.arm.rotation.x = -1.3 + 0.12 * amp * Math.abs(Math.sin(now * 9 + m.phase));
          break;
        }
      }
    }
    // 겨눈 쪽 조명
    const tgtL = 10 + 30 * Math.max(0, f.bias) + 10 * f.level;
    const tgtR = 10 + 30 * Math.max(0, -f.bias) + 10 * f.level;
    this.leftLight.intensity += (tgtL - this.leftLight.intensity) * 0.08;
    this.rightLight.intensity += (tgtR - this.rightLight.intensity) * 0.08;
    this.renderer.render(this.scene, this.camera);
  }
}

// ---------------------------------------------------------------------------
// 도형 · 재질
// ---------------------------------------------------------------------------
function box(w: number, h: number, d: number, m: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
}
function cyl(rt: number, rb: number, h: number, m: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 14), m);
}
function sphere(r: number, m: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m);
}

/** 나무 바닥 무늬 (캔버스로 그림) */
function woodFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    const l = 38 + ((i * 37) % 11);
    g.fillStyle = `hsl(28, 45%, ${l}%)`;
    g.fillRect(0, i * 16, 256, 16);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, i * 16, 256, 1);
    g.fillRect(((i * 97) % 200) + 20, i * 16, 1, 16);
  }
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(60,30,10,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 30 + Math.random() * 60, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
