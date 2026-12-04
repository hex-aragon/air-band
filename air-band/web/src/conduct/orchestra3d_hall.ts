// 3D 오케스트라 공연장: 나무 무대 · 계단 단 · 나무 반사벽 · 무대 뒤 객석(어둠 속 관객) · 지휘대 · 빛줄기 · 먼지
//
// [한눈에 보기]
//   좌표: 지휘대 = C(0, 0, 3.5). 단원은 C를 중심으로 반원 줄에 앉는다.
//   "각도"는 지휘자가 보는 정면(-Z)에서 왼쪽이 +, 오른쪽이 - (지휘 화면의 겨눔 방향과 같은 부호).
//   움직이지 않는 것들(벽판 · 객석 의자 · 관객)은 InstancedMesh로 한 번에 그린다.

import * as THREE from 'three';
import { beamTexture, dotTexture, mat, merge, tf, wallPanelTexture, woodFloorTexture } from './orchestra3d_geo';
import { PartLib } from './orchestra3d_rig';

export const CENTER = new THREE.Vector3(0, 0, 3.5);
const DEG = Math.PI / 180;

/** 지휘자 기준 각도(도, + 왼쪽) · 반지름 → 무대 위 점 */
export function polar(angDeg: number, r: number, y = 0): THREE.Vector3 {
  const a = angDeg * DEG;
  return new THREE.Vector3(CENTER.x - Math.sin(a) * r, y, CENTER.z - Math.cos(a) * r);
}

/** 계단 단: [앞 반지름, 높이] (각도 -30° ~ 38°, 관악 · 금관 · 팀파니가 앉음) */
export const RISERS: [number, number][] = [
  [4.05, 0.2],
  [4.85, 0.4],
  [5.65, 0.6],
];
const RISER_A0 = -30;
const RISER_A1 = 38;
const WALL_R = 7.4;

export interface Hall {
  group: THREE.Group;
  lib: PartLib;
  /** 빛줄기 메시 (불투명도로 밝기 조절) */
  beams: THREE.Mesh[];
  dust: THREE.Points | null;
  update(t: number): void;
}

/** 원호 띠 (윗면): 각도 a0~a1(도), 반지름 r0~r1, 높이 y */
function arcTop(r0: number, r1: number, a0: number, a1: number, y: number): THREE.BufferGeometry {
  // RingGeometry 각도 φ와 "지휘자 기준 각도"의 관계: φ = 90° + ang
  const g = new THREE.RingGeometry(r0, r1, 48, 1, (90 + a0) * DEG, (a1 - a0) * DEG);
  g.rotateX(-Math.PI / 2);
  g.translate(CENTER.x, y, CENTER.z);
  // 나무 무늬가 미터 단위로 깔리게 UV = 바닥 좌표
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.4, pos.getZ(i) / 2.4);
  return g;
}
/** 원호 앞면 (세로 띠) */
function arcFront(r: number, a0: number, a1: number, y0: number, y1: number): THREE.BufferGeometry {
  // CylinderGeometry 각도 θ: x = r sinθ, z = r cosθ → θ = ang + 180°
  const g = new THREE.CylinderGeometry(r, r, y1 - y0, 48, 1, true, (180 + a0) * DEG, (a1 - a0) * DEG);
  g.translate(CENTER.x, (y0 + y1) / 2, CENTER.z);
  return g;
}

export function buildHall(lowEnd: boolean): Hall {
  const group = new THREE.Group();
  const lib = new PartLib();
  const floorTex = woodFloorTexture();
  floorTex.repeat.set(1, 1);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.38, metalness: 0.0, color: 0xc89366 });
  const riserFaceMat = new THREE.MeshStandardMaterial({ color: 0x3a2213, roughness: 0.6 });

  // 무대 바닥: 앞은 일자(z=5.2), 뒤는 둥근 벽까지
  const stage = arcTop(0.001, WALL_R + 0.2, -90, 90, 0);
  const front = new THREE.PlaneGeometry(16, 3.0);
  front.rotateX(-Math.PI / 2);
  front.translate(0, 0, CENTER.z + 1.5);
  const pos = front.attributes.position;
  const uv = front.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.4, pos.getZ(i) / 2.4);
  const floor = new THREE.Mesh(merge([stage, front]), floorMat);
  floor.receiveShadow = true;
  group.add(floor);

  // 계단 단 (윗면 나무 + 앞면 어두운 나무)
  for (let i = 0; i < RISERS.length; i++) {
    const [r, y] = RISERS[i];
    const top = new THREE.Mesh(arcTop(r, WALL_R, RISER_A0, RISER_A1, y), floorMat);
    top.receiveShadow = true;
    const face = new THREE.Mesh(arcFront(r, RISER_A0, RISER_A1, 0, y), riserFaceMat);
    // 양 옆 마구리
    group.add(top, face);
    for (const a of [RISER_A0, RISER_A1]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.04, y, WALL_R - r), riserFaceMat);
      const mid = polar(a, (r + WALL_R) / 2, y / 2);
      side.position.copy(mid);
      side.lookAt(CENTER.x, y / 2, CENTER.z);
      group.add(side);
    }
  }

  // 나무 반사벽: 세로 판을 원호로 (판마다 살짝 다른 각도 → 빛이 결을 따라 반짝임)
  const panelMat = new THREE.MeshStandardMaterial({ map: wallPanelTexture(), roughness: 0.55, color: 0xd8b090 });
  lib.define('panel', new THREE.BoxGeometry(0.86, 2.7, 0.08), panelMat, false);
  const wallBones: THREE.Object3D[] = [];
  for (let a = -84; a <= 84; a += 6.6) {
    const b = new THREE.Object3D();
    b.position.copy(polar(a, WALL_R + 0.05, 1.35));
    b.lookAt(CENTER.x, 1.35, CENTER.z);
    b.rotateY(Math.sin(a * 1.7) * 0.06);
    b.rotateX(-0.04);
    wallBones.push(b);
    lib.add('panel', b);
  }
  // 벽 위 처마 (어두운 띠) + 따뜻한 벽등
  const cornice = new THREE.Mesh(arcFront(WALL_R - 0.05, -88, 88, 2.7, 2.92), new THREE.MeshStandardMaterial({ color: 0x2a1609, roughness: 0.5, side: THREE.DoubleSide }));
  group.add(cornice);
  const sconceMat = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffb860, emissiveIntensity: 3.0 });
  lib.define('sconce', new THREE.SphereGeometry(0.06, 10, 8), sconceMat, false);
  for (let a = -80; a <= 80; a += 20) {
    const b = new THREE.Object3D();
    b.position.copy(polar(a, WALL_R - 0.15, 2.45));
    wallBones.push(b);
    lib.add('sconce', b, mat(0, 0, 0, 0, 0, 0, 1, 1.4, 1));
  }

  // 무대 뒤 객석 (합창석): 계단 6줄, 빨간 의자, 어둠 속 관객 실루엣
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x24150c, roughness: 0.8 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x7a1820, roughness: 0.85 });
  const personMat = new THREE.MeshStandardMaterial({ color: 0x15110f, roughness: 0.9 });
  lib.define('seat', merge([tf(new THREE.BoxGeometry(0.46, 0.1, 0.42), 0, 0.42, 0), tf(new THREE.BoxGeometry(0.46, 0.5, 0.08), 0, 0.68, -0.2, -0.15)]), seatMat, false);
  lib.define('person', merge([tf(new THREE.CapsuleGeometry(0.17, 0.32, 2, 6), 0, 0.75, -0.04, 0, 0, 0, 1, 1, 0.7), tf(new THREE.SphereGeometry(0.1, 8, 6), 0, 1.2, -0.02)]), personMat, false);
  const tiers: THREE.BufferGeometry[] = [];
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 7; row++) {
    const r = WALL_R + 0.5 + row * 0.8;
    const y = 2.92 + row * 0.42;
    tiers.push(arcTop(r - 0.4, r + 0.4, -78, 78, y), arcFront(r - 0.4, -78, 78, y - 0.42, y));
    const step = (0.56 / r) / DEG;
    for (let a = -76; a <= 76; a += step) {
      const b = new THREE.Object3D();
      b.position.copy(polar(a, r, y));
      b.lookAt(CENTER.x, y, CENTER.z);
      wallBones.push(b);
      lib.add('seat', b);
      if (rnd() < 0.55) lib.add('person', b, mat(0, 0, 0, 0, (rnd() - 0.5) * 0.4, 0, 1 + (rnd() - 0.5) * 0.15, 1 + (rnd() - 0.5) * 0.12, 1));
    }
  }
  const tierMesh = new THREE.Mesh(merge(tiers), tierMat);
  group.add(tierMesh);

  // 지휘대 · 지휘자 보면대(펼친 총보 + 작은 등)
  const podium = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.22, 32), new THREE.MeshStandardMaterial({ color: 0x3a0f12, roughness: 0.9 }));
  podium.position.set(CENTER.x, 0.11, CENTER.z + 0.05);
  podium.receiveShadow = true;
  group.add(podium);
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.35, metalness: 0.5 });
  const desk = new THREE.Mesh(merge([tf(new THREE.BoxGeometry(0.78, 0.5, 0.025), 0, 0, 0), tf(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 8), 0, -0.6, -0.1, 0.42)]), deskMat);
  desk.position.set(CENTER.x, 1.05, CENTER.z - 0.5);
  desk.rotation.x = -0.75;
  group.add(desk);
  const scoreMat = new THREE.MeshStandardMaterial({ color: 0x8f8676, roughness: 0.95, emissive: 0xffe0b0, emissiveIntensity: 0.03 });
  for (const s of [-1, 1]) {
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.46), scoreMat);
    page.position.set(s * 0.185, 0, 0.015);
    page.rotation.y = -s * 0.08;
    desk.add(page);
  }

  // 빛줄기 (천장 조명에서 내려오는 원뿔, 가산 혼합) — 실제 조명은 orchestra3d.ts의 SpotLight
  const beamTex = beamTexture();
  const beams: THREE.Mesh[] = [];
  const beamGeo = new THREE.CylinderGeometry(0.12, 1.5, 1, 24, 1, true);
  beamGeo.translate(0, -0.5, 0);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.MeshBasicMaterial({ map: beamTex, color: 0xffd6a0, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const b = new THREE.Mesh(beamGeo, m);
    b.renderOrder = 5;
    beams.push(b);
    group.add(b);
  }

  // 먼지 (빛 속에서 천천히 떠다님)
  let dust: THREE.Points | null = null;
  if (!lowEnd) {
    const n = 420;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (Math.random() - 0.5) * 12;
      p[i * 3 + 1] = Math.random() * 5;
      p[i * 3 + 2] = CENTER.z - Math.random() * 9;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.035, map: dotTexture(), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe2b8 }));
    group.add(dust);
  }

  // 고정 뼈 → 인스턴스 (한 번만)
  for (const b of wallBones) b.updateMatrixWorld(true);
  lib.build(false);
  group.add(lib.group);

  return {
    group,
    lib,
    beams,
    dust,
    update(t: number): void {
      if (!dust) return;
      dust.rotation.y = Math.sin(t * 0.03) * 0.05;
      dust.position.y = Math.sin(t * 0.11) * 0.15;
    },
  };
}

/** 빛줄기 하나를 천장 점 → 바닥 점으로 맞춤 */
export function aimBeam(beam: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, radius: number): void {
  const d = to.clone().sub(from);
  const len = d.length();
  beam.position.copy(from);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
  beam.scale.set(radius / 1.5, len, radius / 1.5);
}
