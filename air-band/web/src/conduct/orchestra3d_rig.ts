// 3D 오케스트라 단원: 뼈대 · 자세 · 연주 동작 (orchestra3d.ts에서 씀)
//
// [한눈에 보기]
//   단원 한 명 = 보이지 않는 뼈(Object3D) 묶음. 몸통 · 머리 · 팔 · 손 · 다리 · 악기 · 활이 뼈에 붙어 있다.
//   뼈를 매 프레임 움직인 뒤, 같은 모양끼리 InstancedMesh 한 개로 몰아서 그린다(PartLib).
//   → 단원이 40명이 넘어도 그리기 호출은 모양 종류 수(약 40번)뿐이라 노트북 · 폰에서도 가볍다.
//
//   팔은 "손이 갈 곳"을 정하면 어깨 · 팔꿈치가 따라오는 두 마디 IK로 움직인다.
//     현악 : 손 = 활 손잡이. 활이 줄 위 한 점을 지나도록 박마다 밀고 당김 (마디 첫 박 = 내림활)
//     관악 : 손 = 악기 위 두 점. 악기를 입에 대거나(연주) 무릎에 내려놓는다(쉼)
//     팀파니 : 손 → 채 끝이 북 가죽을 때림.  피아노 : 손이 건반 위에서 튐
//
// [설명] 단원 좌표: 지휘자를 보는 쪽 = +Z, 단원의 왼쪽 = +X, 위 = +Y.
//   hips(골반) 아래 좌표로 팔 목표를 계산하고, spine(상체)이 흔들리면 어깨도 같이 움직인다.

import * as THREE from 'three';
import { geos, mat } from './orchestra3d_geo';

export type Kind = 'violin' | 'viola' | 'cello' | 'bass' | 'flute' | 'oboe' | 'clarinet' | 'bassoon' | 'horn' | 'trumpet' | 'trombone' | 'timpani' | 'piano';

// ---------------------------------------------------------------------------
// 같은 모양 몰아 그리기
// ---------------------------------------------------------------------------
interface Slot {
  bone: THREE.Object3D;
  offset: THREE.Matrix4 | null;
  color: THREE.Color | null;
}
interface LibKind {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  shadow: boolean;
  slots: Slot[];
  mesh: THREE.InstancedMesh | null;
}

export class PartLib {
  readonly group = new THREE.Group();
  private kinds = new Map<string, LibKind>();
  private tmp = new THREE.Matrix4();

  define(key: string, geo: THREE.BufferGeometry, material: THREE.Material, shadow = true): void {
    this.kinds.set(key, { geo, mat: material, shadow, slots: [], mesh: null });
  }

  add(key: string, bone: THREE.Object3D, offset: THREE.Matrix4 | null = null, color: THREE.Color | number | null = null): void {
    const k = this.kinds.get(key);
    if (!k) throw new Error(`모양 없음: ${key}`);
    k.slots.push({ bone, offset, color: color === null ? null : new THREE.Color(color) });
  }

  /** 모은 자리 수만큼 InstancedMesh를 만든다 */
  build(shadows: boolean): void {
    for (const k of this.kinds.values()) {
      if (!k.slots.length) continue;
      const mesh = new THREE.InstancedMesh(k.geo, k.mat, k.slots.length);
      mesh.castShadow = shadows && k.shadow;
      mesh.receiveShadow = shadows;
      mesh.frustumCulled = false;
      k.slots.forEach((s, i) => {
        if (s.color) mesh.setColorAt(i, s.color);
        else if (mesh.instanceColor || k.slots.some((x) => x.color)) mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      });
      k.mesh = mesh;
      this.group.add(mesh);
    }
    this.sync();
  }

  setShadows(on: boolean): void {
    for (const k of this.kinds.values()) {
      if (!k.mesh) continue;
      k.mesh.castShadow = on && k.shadow;
      k.mesh.receiveShadow = on;
    }
  }

  reset(): void {
    for (const k of this.kinds.values()) {
      if (k.mesh) {
        this.group.remove(k.mesh);
        k.mesh.dispose();
      }
      k.mesh = null;
      k.slots = [];
    }
  }

  /** 뼈의 지금 위치를 인스턴스 행렬로 옮김 (뼈의 matrixWorld가 먼저 갱신돼 있어야 함) */
  sync(): void {
    for (const k of this.kinds.values()) {
      const mesh = k.mesh;
      if (!mesh) continue;
      for (let i = 0; i < k.slots.length; i++) {
        const s = k.slots[i];
        if (s.offset) mesh.setMatrixAt(i, this.tmp.multiplyMatrices(s.bone.matrixWorld, s.offset));
        else mesh.setMatrixAt(i, s.bone.matrixWorld);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------
// 재질
// ---------------------------------------------------------------------------
export function makeMaterials() {
  const std = (color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    suit: std(0x16171c, 0.72),
    shirt: std(0xf1ede4, 0.8),
    // 피부 · 머리는 인스턴스 색으로 사람마다 다르게 (재질 색은 흰색)
    skin: std(0xffffff, 0.62),
    hair: std(0xffffff, 0.85),
    chair: std(0x1d1e23, 0.6, 0.1),
    stand: std(0x101114, 0.4, 0.5),
    paper: std(0xcdbfa6, 0.95, 0, { emissive: 0xffe2b0, emissiveIntensity: 0.05 }),
    lamp: std(0x222222, 0.4, 0.3, { emissive: 0xffc070, emissiveIntensity: 1.1 }),
    varnish: std(0xa0521f, 0.32, 0.05),
    darkVarnish: std(0x5a2a10, 0.35, 0.05),
    ebony: std(0x0d0b0a, 0.35, 0.1),
    strings: std(0xe8e0d0, 0.3, 0.8),
    bowStick: std(0x3a1a0c, 0.4),
    bowHair: std(0xb8ae98, 0.85),
    brass: std(0xe0b04a, 0.22, 1.0),
    silver: std(0xd8dce3, 0.2, 1.0),
    blackWood: std(0x121014, 0.3, 0.1),
    copper: std(0xc07040, 0.28, 1.0),
    drumHead: std(0xf0e6d0, 0.75),
    pianoBlack: std(0x060608, 0.12, 0.2),
    keys: std(0xffffff, 0.4),
  };
}
export type Mats = ReturnType<typeof makeMaterials>;

// ---------------------------------------------------------------------------
// 단원
// ---------------------------------------------------------------------------
const SKIN = [0xf1c7a8, 0xe0ac8a, 0xc68a64, 0xf5d3bb, 0x9a6544, 0xe8b996];
const HAIR = [0x1c1410, 0x2e1f15, 0x4a3020, 0x0e0d0d, 0x8a8a86, 0x6b4a2a, 0xb89060];

const UP = new THREE.Vector3(0, 1, 0);
const UPPER = 0.29;
const LOWER = 0.27;

/** 매 프레임 공통 값 */
export interface AnimCtx {
  /** 화면 시각 (초) */
  t: number;
  /** 지난 프레임부터 (초) */
  dt: number;
  /** 지금 박 (소수, 연주 전이면 마지막 값) */
  beat: number;
  spb: number;
  playing: boolean;
  /** 셈여림 0~1 */
  level: number;
  /** 활 위치 0(손잡이 쪽) ~ 1(끝 쪽), 박마다 왕복 */
  bowU: number;
  /** 지휘 박 반응 (0~1, 박 직후 튀었다 줄어듦) */
  nod: number;
}

export interface Musician {
  kind: Kind;
  /** 소리 파트 id (없으면 쉬는 단원) */
  part: string | null;
  group: 'strings' | 'winds';
  /** 지휘자 기준 방향 (도, + = 왼쪽) */
  angle: number;
  root: THREE.Object3D;
  hips: THREE.Object3D;
  spine: THREE.Object3D;
  neck: THREE.Object3D;
  head: THREE.Object3D;
  uL: THREE.Object3D;
  fL: THREE.Object3D;
  hL: THREE.Object3D;
  uR: THREE.Object3D;
  fR: THREE.Object3D;
  hR: THREE.Object3D;
  inst: THREE.Object3D;
  bow: THREE.Object3D | null;
  slide: THREE.Object3D | null;
  malletL: THREE.Object3D | null;
  malletR: THREE.Object3D | null;
  lid: THREE.Object3D | null;
  /** 악기 길이 (현악기 몸통) */
  L: number;
  bowLen: number;
  phase: number;
  /** 0 쉼(악기 내림) ~ 1 연주 자세 */
  ready: number;
  readyT: number;
  /** 소리 나는 중 0~1 */
  act: number;
  /** 지휘자 보기 0~1 */
  look: number;
  lookT: number;
  /** 조명 강조 0~1 */
  hl: number;
  /** 지휘자를 볼 때 고개 각도 (위로 +) */
  lookUp: number;
  /** 마지막으로 본 음 시작 시각 (새 음 감지) */
  lastNote: number;
  noteCount: number;
  /** 새 음이 시작된 화면 시각 */
  noteAt: number;
  /** 팀파니: 이번 음을 친 손 (1 오른손, -1 왼손) */
  hitHand: number;
  slidePos: number;
  slideT: number;
  /** 세게(벨 업) 0~1 */
  forte: number;
}

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

/** 축 두 개(길이 방향 · 앞판 방향)로 회전 만들기 */
function basis(along: THREE.Vector3, front: THREE.Vector3): THREE.Quaternion {
  const y = along.clone().normalize();
  const z = front.clone().sub(y.clone().multiplyScalar(front.dot(y))).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
/** +Z 축을 dir로 (관악기) 돌리고, 위쪽은 up에 가깝게 */
function aimZ(dir: THREE.Vector3, up = UP): THREE.Quaternion {
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
const P = (pos: [number, number, number], quat: THREE.Quaternion): Pose => ({ pos: new THREE.Vector3(...pos), quat });
const E = (x: number, y: number, z: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));

/** 악기별 연주 · 쉼 자세 (spine 좌표, 첼로 · 베이스는 hips 좌표) */
const POSES: Partial<Record<Kind, { play: Pose; rest: Pose }>> = {
  violin: {
    play: P([0.06, 0.47, 0.07], basis(new THREE.Vector3(0.62, -0.12, 0.78), new THREE.Vector3(-0.38, 0.92, 0))),
    rest: P([0.13, -0.02, 0.34], basis(new THREE.Vector3(0.05, 0.95, 0.2), new THREE.Vector3(0, 0, 1))),
  },
  cello: {
    play: P([0.0, -0.36, 0.42], basis(new THREE.Vector3(0.13, 0.94, -0.3), new THREE.Vector3(0, 0.3, 0.95))),
    rest: P([0.0, -0.36, 0.42], basis(new THREE.Vector3(0.13, 0.94, -0.3), new THREE.Vector3(0, 0.3, 0.95))),
  },
  bass: {
    play: P([0.06, -0.4, 0.42], basis(new THREE.Vector3(0.2, 0.95, -0.22), new THREE.Vector3(-0.15, 0.2, 0.97))),
    rest: P([0.06, -0.4, 0.42], basis(new THREE.Vector3(0.2, 0.95, -0.22), new THREE.Vector3(-0.15, 0.2, 0.97))),
  },
  oboe: { play: P([0, 0.655, 0.1], aimZ(new THREE.Vector3(0, -0.74, 0.67))), rest: P([-0.13, 0.36, 0.3], aimZ(new THREE.Vector3(0.05, -0.97, 0.2), new THREE.Vector3(0, 0, -1))) },
  clarinet: { play: P([0, 0.655, 0.1], aimZ(new THREE.Vector3(0, -0.78, 0.62))), rest: P([-0.13, 0.4, 0.3], aimZ(new THREE.Vector3(0.05, -0.97, 0.2), new THREE.Vector3(0, 0, -1))) },
  flute: { play: P([0.02, 0.66, 0.1], aimZ(new THREE.Vector3(-0.93, -0.14, 0.33))), rest: P([0.26, 0.06, 0.32], aimZ(new THREE.Vector3(-1, 0.02, 0.05))) },
  bassoon: { play: P([0, 0.655, 0.09], E(0.05, 0.25, -0.38)), rest: P([-0.32, 0.22, 0.2], E(0, 0.3, -0.1)) },
  horn: { play: P([0, 0.655, 0.09], E(0, 0, 0)), rest: P([0.02, 0.3, 0.2], E(0.55, 0.2, 0)) },
  trumpet: { play: P([0, 0.655, 0.1], E(0.22, 0, 0)), rest: P([-0.14, 0.12, 0.3], E(-1.25, 0, 0)) },
  trombone: { play: P([0, 0.655, 0.1], E(0.28, 0.05, 0)), rest: P([-0.28, 0.2, 0.24], E(-1.35, 0, 0)) },
};
POSES.viola = POSES.violin;

/** 악기별 손 위치 (악기 좌표). 현악기는 L(몸통 길이) 배수 */
const HANDS: Partial<Record<Kind, { L: [number, number, number]; R: [number, number, number] }>> = {
  oboe: { L: [0, -0.02, 0.2], R: [0, -0.02, 0.4] },
  clarinet: { L: [0, -0.02, 0.22], R: [0, -0.02, 0.44] },
  flute: { L: [0.0, -0.02, 0.1], R: [0.0, -0.02, 0.42] },
  bassoon: { L: [0.03, -0.25, 0.17], R: [0.06, -0.55, 0.16] },
  horn: { L: [-0.06, -0.2, 0.22], R: [-0.3, -0.37, -0.02] },
  trumpet: { L: [0.03, -0.05, 0.22], R: [0, -0.01, 0.15] },
  trombone: { L: [0.03, -0.03, 0.08], R: [0, -0.06, 0.12] },
};

/** 악기 종류 · 자리 → 단원 하나를 만들어 lib에 모양을 등록 */
export function buildMusician(
  lib: PartLib,
  kind: Kind,
  part: string | null,
  group: 'strings' | 'winds',
  pos: THREE.Vector3,
  angle: number,
  conductor: THREE.Vector3,
  parent: THREE.Object3D,
  rnd: () => number,
): Musician {
  const G = geos();
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const root = new THREE.Object3D();
  root.position.copy(pos);
  parent.add(root);
  root.lookAt(conductor.x, pos.y, conductor.z);
  if (kind === 'piano') root.rotateY(-1.15); // 피아니스트는 옆을 보고 앉음 (지휘자는 왼쪽에)
  const tall = kind === 'bass' || kind === 'timpani';
  const seatH = tall ? 0.74 : kind === 'piano' ? 0.52 : 0.48;

  // 의자
  if (kind === 'piano') lib.add('bench', root, mat(0, 0, -0.04));
  else if (tall) lib.add('stool', root, mat(0, 0, -0.05));
  else lib.add('chair', root, mat(0, 0, -0.02));

  const hips = new THREE.Object3D();
  hips.position.set(0, seatH + 0.06, -0.04);
  root.add(hips);
  const spine = new THREE.Object3D();
  hips.add(spine);
  const neck = new THREE.Object3D();
  neck.position.set(0, 0.56, 0);
  spine.add(neck);
  const head = new THREE.Object3D();
  head.position.set(0, 0.13, 0.005);
  neck.add(head);

  const skin = pick(SKIN);
  const hairC = pick(HAIR);
  lib.add('torso', spine);
  lib.add('shirt', spine, mat(0, 0.45, 0.107, -0.08));
  lib.add('neck', neck, mat(0, 0.03, 0), skin);
  lib.add('head', head, null, skin);
  lib.add('face', head);
  lib.add(rnd() < 0.4 ? 'longHair' : 'hair', head, mat(0, 0.012, -0.012, 0, 0, 0, 1 + rnd() * 0.06, 1, 1), hairC);

  // 다리 (고정). 첼로 · 베이스는 무릎을 벌림
  const knee = kind === 'cello' ? 0.23 : kind === 'bass' ? 0.16 : 0.11;
  const floorY = -(seatH + 0.06);
  for (const s of [1, -1]) {
    const hip = new THREE.Vector3(0.1 * s, -0.02, 0.03);
    const kn = new THREE.Vector3(knee * s, -0.03 - (tall ? 0.12 : 0), 0.44);
    const ankle = new THREE.Vector3((knee + 0.01) * s, floorY + 0.08, tall ? 0.38 : 0.47);
    const th = segBone(hips, hip, kn);
    lib.add('thigh', th);
    const sh = segBone(hips, kn, ankle);
    lib.add('shin', sh, mat(0, 0, 0, 0, 0, 0, 1, kn.distanceTo(ankle), 1));
    const shoe = new THREE.Object3D();
    shoe.position.set(ankle.x, floorY, ankle.z - 0.03);
    hips.add(shoe);
    lib.add('shoe', shoe);
  }

  // 팔 (hips 아래, 매 프레임 IK로 자리 잡음)
  const mk = (): THREE.Object3D => {
    const o = new THREE.Object3D();
    hips.add(o);
    return o;
  };
  const uL = mk();
  const fL = mk();
  const hL = mk();
  const uR = mk();
  const fR = mk();
  const hR = mk();
  for (const u of [uL, uR]) lib.add('upperArm', u);
  for (const f of [fL, fR]) lib.add('foreArm', f);
  for (const h of [hL, hR]) lib.add('hand', h, null, skin);

  const m: Musician = {
    kind, part, group, angle, root, hips, spine, neck, head, uL, fL, hL, uR, fR, hR,
    inst: new THREE.Object3D(), bow: null, slide: null, malletL: null, malletR: null, lid: null,
    L: 1, bowLen: 0.7, phase: rnd() * Math.PI * 2,
    ready: 0, readyT: 0, act: 0, look: 1, lookT: 1, hl: 0, lookUp: 0,
    lastNote: -Infinity, noteCount: 0, noteAt: -Infinity, hitHand: 1, slidePos: 0.1, slideT: 0.1, forte: 0,
  };
  // 지휘자를 볼 때 고개를 드는 각도
  const headY = pos.y + seatH + 0.06 + 0.7;
  m.lookUp = Math.atan2(conductor.y - headY, Math.hypot(conductor.x - pos.x, conductor.z - pos.z));

  // 악기
  const inst = m.inst;
  switch (kind) {
    case 'violin':
    case 'viola':
    case 'cello':
    case 'bass': {
      const L = { violin: 0.36, viola: 0.41, cello: 0.76, bass: 1.12 }[kind];
      m.L = L;
      m.bowLen = { violin: 0.74, viola: 0.74, cello: 0.72, bass: 0.68 }[kind];
      const big = kind === 'cello' || kind === 'bass';
      (big ? hips : spine).add(inst);
      const t = big ? 1.0 : 0.85; // 두께 비율
      lib.add(big ? 'fiddleDark' : 'fiddle', inst, mat(0, 0, 0, 0, 0, 0, L, L, L * t));
      lib.add('fiddleNeck', inst, mat(0, 0, 0, 0, 0, 0, L, L, L));
      lib.add('fiddleStrings', inst, mat(0, 0, 0, 0, 0, 0, L, L, L));
      if (big) {
        const pinLen = (seatH + 0.06 - 0.36 - (kind === 'bass' ? 0.04 : 0)) / 0.94;
        lib.add('endpin', inst, mat(0, 0, 0, 0, 0, 0, 1, Math.max(0.05, pinLen + 0.02), 1));
      }
      const bow = mk();
      lib.add('bowStick', bow, mat(0, 0, 0, 0, 0, 0, 1, m.bowLen, 1));
      lib.add('bowHair', bow, mat(0, 0, 0, 0, 0, 0, 1, m.bowLen, 1));
      m.bow = bow;
      break;
    }
    case 'flute':
    case 'oboe':
    case 'clarinet':
    case 'bassoon':
    case 'horn':
    case 'trumpet':
    case 'trombone': {
      spine.add(inst);
      if (kind === 'flute') {
        lib.add('flute', inst);
        lib.add('keysSilver', inst, mat(0, 0.0, 0.0, 0, 0, 0, 0.75, 0.75, 1));
      } else if (kind === 'oboe' || kind === 'clarinet') {
        lib.add(kind, inst);
        lib.add('keysSilver', inst, mat(0, 0, 0.02, 0, 0, 0, 1, 1, 1));
      } else if (kind === 'bassoon') lib.add('bassoon', inst);
      else if (kind === 'horn') lib.add('horn', inst);
      else if (kind === 'trumpet') lib.add('trumpet', inst);
      else {
        lib.add('tromboneBody', inst);
        const slide = new THREE.Object3D();
        slide.position.set(0, -0.0, 0.1);
        inst.add(slide);
        lib.add('tromboneSlide', slide);
        m.slide = slide;
      }
      break;
    }
    case 'timpani': {
      root.add(inst);
      for (const [x, z, r] of [
        [0.4, 0.62, 0.34],
        [-0.38, 0.6, 0.3],
      ] as const) {
        lib.add('kettle', inst, mat(x, 0, z, 0, 0, 0, r, 1, r));
        lib.add('drumHead', inst, mat(x, 0, z, 0, 0, 0, r, 1, r));
      }
      const ml = mk();
      const mr = mk();
      for (const b of [ml, mr]) {
        lib.add('mallet', b, mat(0, 0, 0, 0, 0, 0, 1, 0.34, 1));
        lib.add('malletHead', b, mat(0, 0.34, 0));
      }
      m.malletL = ml;
      m.malletR = mr;
      break;
    }
    case 'piano': {
      root.add(inst);
      inst.position.set(0, 0, 0.44);
      lib.add('pianoCase', inst);
      lib.add('pianoKeys', inst);
      const lid = new THREE.Object3D();
      lid.position.set(0.75, 1.0, 0);
      inst.add(lid);
      lib.add('pianoLid', lid);
      m.lid = lid;
      break;
    }
  }
  void G;
  return m;
}

/** 두 점 사이에 놓이는 뼈 (+Y가 a→b) */
function segBone(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): THREE.Object3D {
  const o = new THREE.Object3D();
  placeSeg(o, a, b);
  parent.add(o);
  return o;
}
const _d = new THREE.Vector3();
function placeSeg(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  o.position.addVectors(a, b).multiplyScalar(0.5);
  _d.subVectors(b, a).normalize();
  o.quaternion.setFromUnitVectors(UP, _d);
}

// ---------------------------------------------------------------------------
// IK · 자세
// ---------------------------------------------------------------------------
const SH_L = new THREE.Vector3(0.19, 0.47, 0.0);
const SH_R = new THREE.Vector3(-0.19, 0.47, 0.0);
const _t = new THREE.Vector3();
const _e = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();

/** 두 마디 팔: 어깨(hips 좌표) → 손 목표. pole = 팔꿈치가 향할 쪽 */
function arm(u: THREE.Object3D, f: THREE.Object3D, h: THREE.Object3D, shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3): void {
  _d.subVectors(target, shoulder);
  let L = _d.length();
  const maxL = UPPER + LOWER - 0.005;
  if (L > maxL) L = maxL;
  if (L < 0.06) L = 0.06;
  _d.normalize();
  _t.copy(shoulder).addScaledVector(_d, L);
  const x = (UPPER * UPPER - LOWER * LOWER + L * L) / (2 * L);
  const hgt = Math.sqrt(Math.max(0, UPPER * UPPER - x * x));
  _n.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _e.copy(shoulder).addScaledVector(_d, x).addScaledVector(_n, hgt);
  placeSeg(u, shoulder, _e);
  placeSeg(f, _e, _t);
  h.quaternion.copy(f.quaternion);
  _p.subVectors(_t, _e).normalize();
  h.position.copy(_t).addScaledVector(_p, 0.04);
}

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _hand = new THREE.Vector3();
const POLE_R = new THREE.Vector3(-0.8, -0.55, -0.2);
const POLE_L = new THREE.Vector3(0.8, -0.55, -0.2);
const POLE_DOWN_L = new THREE.Vector3(0.25, -1, 0.15);
const POLE_DOWN_R = new THREE.Vector3(-0.25, -1, 0.15);

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

/** 악기 뼈를 쉼 ↔ 연주 자세 사이로 */
function placeInst(m: Musician, r: number, extra?: THREE.Quaternion): void {
  const ps = POSES[m.kind];
  if (!ps) return;
  m.inst.position.lerpVectors(ps.rest.pos, ps.play.pos, r);
  m.inst.quaternion.slerpQuaternions(ps.rest.quat, ps.play.quat, r);
  if (extra) m.inst.quaternion.multiply(extra);
}

/** 악기 좌표의 점 → hips 좌표 */
function instToHips(m: Musician, local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  m.inst.updateMatrix();
  out.copy(local).applyMatrix4(m.inst.matrix);
  if (m.inst.parent === m.spine) out.applyMatrix4(m.spine.matrix);
  else if (m.inst.parent === m.root) {
    // root 좌표 → hips 좌표
    out.sub(m.hips.position);
  }
  return out;
}

function shoulders(m: Musician): { L: THREE.Vector3; R: THREE.Vector3 } {
  m.spine.updateMatrix();
  return { L: SH_L.clone().applyMatrix4(m.spine.matrix), R: SH_R.clone().applyMatrix4(m.spine.matrix) };
}

/** 단원 하나를 이번 프레임 자세로 */
export function animate(m: Musician, c: AnimCtx): void {
  const k = 1 - Math.exp(-c.dt * 6);
  m.ready += (m.readyT - m.ready) * (m.readyT > m.ready ? 1 - Math.exp(-c.dt * 5) : 1 - Math.exp(-c.dt * 2.2));
  m.look += (m.lookT - m.look) * k;
  const r = smooth(m.ready);
  const amp = (0.35 + 0.65 * c.level) * (0.3 + 0.7 * m.act);
  const ph = m.phase;

  // 상체: 숨쉬기 + 박에 맞춘 흔들림 + 지휘 박 반응(앞으로 끄덕)
  const breath = Math.sin(c.t * 1.4 + ph) * 0.012;
  const sway = Math.sin(c.beat * Math.PI * 0.5 + ph) * 0.05 * amp * r;
  const lean = (m.kind === 'bass' ? 0.22 : 0.05) * r + 0.06 * amp * r * Math.sin(c.beat * Math.PI + ph) + 0.05 * c.nod;
  m.spine.rotation.set(lean + breath, sway * 0.6, sway);
  m.spine.scale.set(1, 1 + breath * 0.4, 1);

  // 고개: 악보 보기 ↔ 지휘자 보기, 박마다 끄덕
  const lookDown = 0.32;
  let pitch = lookDown + (-m.lookUp - lookDown) * m.look + 0.2 * c.nod * (0.5 + 0.5 * m.look);
  let yaw = 0;
  let roll = 0;
  if (!c.playing && m.readyT < 0.5) {
    // 기다리는 동안 두리번
    yaw += Math.sin(c.t * 0.37 + ph * 3) * 0.25 * (1 - m.look);
  }
  const sh = shoulders(m);

  switch (m.kind) {
    case 'violin':
    case 'viola': {
      placeInst(m, r);
      // 턱을 악기에 대고 왼쪽으로 기울임
      yaw += 0.35 * r;
      roll += -0.22 * r;
      pitch = pitch * (1 - 0.5 * r) + 0.25 * r * (1 - m.look) - 0.1 * r * m.look;
      stringArms(m, c, r, sh, POLE_DOWN_L, POLE_R);
      break;
    }
    case 'cello':
    case 'bass': {
      placeInst(m, 1);
      stringArms(m, c, r, sh, POLE_L, POLE_R);
      break;
    }
    case 'flute':
    case 'oboe':
    case 'clarinet':
    case 'bassoon':
    case 'horn':
    case 'trumpet':
    case 'trombone': {
      // 벨 업: 세게 부를 때 나팔을 듦 (호른 · 트럼펫 · 트롬본)
      const brass = m.kind === 'horn' || m.kind === 'trumpet' || m.kind === 'trombone';
      const lift = brass ? -0.42 * m.forte * r : 0;
      // 소리 날 때 악기 끝이 숨 · 프레이즈에 따라 살짝 오르내림
      const wob = 0.05 * m.act * r * Math.sin(c.t * 2.1 + ph);
      placeInst(m, r, _q.setFromEuler(new THREE.Euler(lift + wob, 0, 0)));
      if (m.slide) {
        m.slidePos += (m.slideT - m.slidePos) * (1 - Math.exp(-c.dt * 14));
        m.slide.position.z = 0.1 + m.slidePos * r;
      }
      if (m.kind === 'flute') {
        yaw += -0.2 * r;
        roll += 0.12 * r;
      }
      // 입에 대면 고개는 덜 움직임 (악기가 따라가게)
      pitch = pitch * (1 - 0.8 * r) + 0.05 * r;
      // 볼: 불 때 살짝 부풂
      const puff = 1 + 0.06 * m.act * r;
      m.head.scale.set(puff, 1, 1 + 0.03 * m.act * r);
      const H = HANDS[m.kind]!;
      const lh = instToHips(m, _a.set(...H.L), new THREE.Vector3());
      const rh = instToHips(m, _b.set(...H.R), new THREE.Vector3());
      if (m.slide) rh.copy(instToHips(m, _b.set(H.R[0], H.R[1], H.R[2] + m.slidePos * r), new THREE.Vector3()));
      arm(m.uL, m.fL, m.hL, sh.L, lh, POLE_DOWN_L);
      arm(m.uR, m.fR, m.hR, sh.R, rh, POLE_DOWN_R);
      break;
    }
    case 'timpani': {
      timpaniArms(m, c, r, sh);
      break;
    }
    case 'piano': {
      if (m.lid) m.lid.rotation.z = -0.62;
      pianoArms(m, c, r, sh);
      break;
    }
  }
  m.neck.rotation.set(pitch * 0.35, yaw * 0.4, roll * 0.5);
  m.head.rotation.set(pitch * 0.65, yaw * 0.6, roll * 0.5);
}

/** 현악기: 왼손은 지판, 오른손은 활(줄 위 한 점을 지나며 왕복) */
function stringArms(m: Musician, c: AnimCtx, r: number, sh: { L: THREE.Vector3; R: THREE.Vector3 }, poleL: THREE.Vector3, poleR: THREE.Vector3): void {
  const L = m.L;
  const big = m.kind === 'cello' || m.kind === 'bass';
  // 왼손: 지판 위 (소리 날 때 손가락 떨림 = 비브라토)
  const vib = Math.sin(c.t * 34 + m.phase) * 0.004 * m.act * r;
  const shift = big ? 0.92 : 1.12;
  const lh = instToHips(m, _a.set(0.0, L * shift + vib, L * (big ? 0.1 : 0.02)), new THREE.Vector3());
  arm(m.uL, m.fL, m.hL, sh.L, lh, poleL);

  // 활이 지나는 점(줄받침과 지판 사이) · 활 방향(줄에 수직, 단원의 오른쪽)
  const contact = instToHips(m, _b.set(0, L * 0.45, L * 0.13), new THREE.Vector3());
  const across = instToHips(m, _c.set(1, L * 0.45, L * 0.13), new THREE.Vector3()).sub(contact).normalize();
  if (across.x > 0) across.negate();
  // 연주 중이 아니면 활은 줄 가운데쯤에 멈춤. 박마다 손잡이 ↔ 끝
  const span = big ? (m.kind === 'bass' ? 0.5 : 0.62) : 0.8;
  const u0 = 0.1;
  const play = 0.5 + (c.bowU - 0.5) * (0.35 + 0.65 * c.level) * (0.25 + 0.75 * m.act);
  const u = u0 + (span - u0) * play;
  // 연주 자세의 손 (활 손잡이)
  const handPlay = contact.clone().addScaledVector(across, u * m.bowLen);
  handPlay.y += 0.02;
  // 쉼: 활을 오른 무릎 위에 세워 듦
  const handRest = new THREE.Vector3(-0.16, big ? 0.05 : 0.02, 0.33);
  _hand.lerpVectors(handRest, handPlay, r);
  arm(m.uR, m.fR, m.hR, sh.R, _hand, poleR);
  // 활: 손에서 줄 쪽으로 (쉼일 때는 앞으로 비스듬히)
  const bow = m.bow!;
  const dirPlay = across.clone().negate();
  const dirRest = new THREE.Vector3(0.1, 0.75, 0.6).normalize();
  _d.copy(dirRest).lerp(dirPlay, r).normalize();
  bow.position.copy(m.hR.position);
  bow.quaternion.setFromUnitVectors(UP, _d);
}

/** 팀파니: 새 음마다 번갈아 한 손으로 내려침 (내려친 순간에서 다시 튀어 오름) */
function timpaniArms(m: Musician, c: AnimCtx, r: number, sh: { L: THREE.Vector3; R: THREE.Vector3 }): void {
  const since = c.t - m.noteAt;
  for (const side of [1, -1] as const) {
    const mallet = side === 1 ? m.malletL! : m.malletR!;
    // 북 가운데보다 살짝 앞쪽을 침 (hips 좌표, 북은 root 좌표)
    const drumX = side === 1 ? 0.4 : -0.38;
    const hit = new THREE.Vector3(drumX * 0.85, 0.87 - m.hips.position.y, 0.42 - m.hips.position.z);
    const struck = m.hitHand === side && since < 0.5;
    // 준비: 채 끝이 가죽 위 0.08~0.2m. 친 직후 0 → 빠르게 튀어 오름
    const ready = (0.06 + 0.12 * r) * (0.6 + 0.6 * c.level);
    const lift = struck ? ready * (1 - Math.exp(-since / 0.07)) + 0.05 * Math.exp(-since / 0.2) * (since > 0.02 ? 1 : 0) : ready + 0.01 * Math.sin(c.t * 3 + side);
    const tip = hit.clone();
    tip.y += lift;
    // 손 = 채 끝에서 몸 쪽으로 0.32m
    const back = new THREE.Vector3(-drumX * 0.25, 0.2 + lift * 0.8, -0.85).normalize();
    const hand = tip.clone().addScaledVector(back, 0.32);
    if (side === 1) arm(m.uL, m.fL, m.hL, sh.L, hand, POLE_L);
    else arm(m.uR, m.fR, m.hR, sh.R, hand, POLE_R);
    const h = side === 1 ? m.hL : m.hR;
    mallet.position.copy(h.position);
    _d.subVectors(tip, h.position).normalize();
    mallet.quaternion.setFromUnitVectors(UP, _d);
  }
}

/** 피아노: 두 손이 건반 위를 오가고 음마다 튐 */
function pianoArms(m: Musician, c: AnimCtx, r: number, sh: { L: THREE.Vector3; R: THREE.Vector3 }): void {
  const since = c.t - m.noteAt;
  const keyY = 0.765 - m.hips.position.y;
  const keyZ = 0.44 - m.hips.position.z - 0.02;
  for (const side of [1, -1] as const) {
    const drift = Math.sin(c.t * 0.6 + m.phase + side) * 0.12 * r;
    const bounce = since < 0.25 ? Math.sin(Math.min(1, since / 0.25) * Math.PI) * 0.05 * (0.5 + c.level) * ((m.noteCount + (side === 1 ? 0 : 1)) % 2 ? 1 : 0.4) : 0;
    const x = side * (0.2 + 0.05 * side) + drift;
    const t = new THREE.Vector3(x, keyY + 0.03 + bounce + (1 - r) * -0.12, keyZ - (1 - r) * 0.12);
    if (side === 1) arm(m.uL, m.fL, m.hL, sh.L, t, POLE_DOWN_L);
    else arm(m.uR, m.fR, m.hR, sh.R, t, POLE_DOWN_R);
  }
}

void _m;
