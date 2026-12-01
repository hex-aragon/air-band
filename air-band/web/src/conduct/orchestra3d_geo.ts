// 3D 오케스트라 도형 · 재질 · 무늬 (orchestra3d.ts에서 씀)
//
// [한눈에 보기]
//   모든 모양은 코드로 만든다(외부 모델 파일 없음 → 저작권 걱정 없음).
//   같은 모양은 InstancedMesh 하나로 여러 번 그리므로, 여기 도형은 "한 번만" 만든다.
//   바이올린 · 비올라 · 첼로 · 콘트라베이스는 같은 "8자 몸통"을 크기만 바꿔 쓴다.
//
// [설명] 악기 도형의 기준(원점 · 축)
//   현악기 몸통 : 길이 1, 아래 끝 = 원점, 위(스크롤) = +Y, 앞판 = +Z
//   관악기      : 원점 = 입에 대는 곳, 관이 +Z 방향으로 뻗음
//   활          : 원점 = 손잡이(프로그), +Y 방향으로 길이 1

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 여러 도형을 하나로 합침 (인덱스 있는 것 · 없는 것 섞여도 되게) */
export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    // 합치려면 속성이 같아야 함: position · normal · uv만 남김
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
    return n;
  });
  const m = mergeGeometries(flat, false);
  m.computeBoundingSphere();
  return m;
}

/** 도형을 옮기고 돌린 복사본 */
export function tf(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return g.clone().applyMatrix4(m);
}

/** 위치 · 회전 · 크기 → 행렬 (인스턴스 오프셋용) */
export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

/** +Y 축 원기둥을 a→b 선분으로 (도형 자체를 변환) */
function tubeBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 8): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyQuaternion(q);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** 나팔(벨): 축 +Z, z0에서 반지름 r0 → z1에서 r1로 확 퍼짐 */
function bell(z0: number, z1: number, r0: number, r1: number, seg = 20): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    // 끝으로 갈수록 급하게 벌어지는 곡선
    const r = r0 + (r1 - r0) * Math.pow(t, 3.2);
    pts.push(new THREE.Vector2(r, z0 + (z1 - z0) * t));
  }
  const g = new THREE.LatheGeometry(pts, seg);
  g.rotateX(Math.PI / 2); // 축 Y → Z
  return g;
}

/** 8자 몸통 윤곽의 반폭 (y = 0~1) */
function fiddleHalfWidth(y: number): number {
  const ell = (c: number, ry: number, rx: number): number => {
    const k = 1 - ((y - c) / ry) ** 2;
    return k > 0 ? rx * Math.sqrt(k) : 0;
  };
  const lower = ell(0.25, 0.26, 0.3);
  const upper = ell(0.77, 0.24, 0.245);
  const waist = y > 0.36 && y < 0.64 ? 0.16 + 0.05 * Math.abs(y - 0.5) * 6 * 0.25 : 0;
  return Math.max(lower, upper, waist, 0.001);
}

export interface Geos {
  torso: THREE.BufferGeometry;
  shirt: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  face: THREE.BufferGeometry;
  hair: THREE.BufferGeometry;
  longHair: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  foreArm: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  shoe: THREE.BufferGeometry;
  chair: THREE.BufferGeometry;
  stool: THREE.BufferGeometry;
  stand: THREE.BufferGeometry;
  paper: THREE.BufferGeometry;
  lamp: THREE.BufferGeometry;
  fiddle: THREE.BufferGeometry;
  fiddleNeck: THREE.BufferGeometry;
  fiddleStrings: THREE.BufferGeometry;
  endpin: THREE.BufferGeometry;
  bowStick: THREE.BufferGeometry;
  bowHair: THREE.BufferGeometry;
  horn: THREE.BufferGeometry;
  trumpet: THREE.BufferGeometry;
  tromboneBody: THREE.BufferGeometry;
  tromboneSlide: THREE.BufferGeometry;
  oboe: THREE.BufferGeometry;
  clarinet: THREE.BufferGeometry;
  flute: THREE.BufferGeometry;
  bassoon: THREE.BufferGeometry;
  keysSilver: THREE.BufferGeometry;
  kettle: THREE.BufferGeometry;
  drumHead: THREE.BufferGeometry;
  mallet: THREE.BufferGeometry;
  malletHead: THREE.BufferGeometry;
  pianoCase: THREE.BufferGeometry;
  pianoLid: THREE.BufferGeometry;
  pianoKeys: THREE.BufferGeometry;
  bench: THREE.BufferGeometry;
}

let cached: Geos | null = null;

/** 모든 도형 (처음 한 번만 만든다) */
export function geos(): Geos {
  if (cached) return cached;
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

  // 몸통: 허리가 잘록하고 어깨가 넓은 회전체를 앞뒤로 눌러 납작하게 (원점 = 골반, 높이 0.6)
  const prof = [
    [0.001, 0],
    [0.15, 0.0],
    [0.165, 0.07],
    [0.148, 0.2],
    [0.165, 0.36],
    [0.195, 0.47],
    [0.17, 0.55],
    [0.07, 0.6],
    [0.001, 0.61],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const torso = new THREE.LatheGeometry(prof, 18);
  torso.scale(1, 1, 0.64);

  // 셔츠 앞 V자 + 나비넥타이
  const vShape = new THREE.Shape();
  vShape.moveTo(-0.045, 0.1);
  vShape.lineTo(0.045, 0.1);
  vShape.lineTo(0, -0.11);
  vShape.closePath();
  const shirt = new THREE.ShapeGeometry(vShape);

  const head = merge([tf(new THREE.SphereGeometry(0.095, 14, 10), 0, 0, 0, 0, 0, 0, 0.9, 1.08, 1), tf(new THREE.ConeGeometry(0.016, 0.04, 6), 0, -0.005, 0.098, Math.PI / 2)]);
  // 얼굴: 눈 두 개 · 눈썹 (어두운 색, 머리 앞면 +Z)
  const face = merge([
    tf(new THREE.SphereGeometry(0.011, 6, 4), 0.032, 0.022, 0.083),
    tf(new THREE.SphereGeometry(0.011, 6, 4), -0.032, 0.022, 0.083),
    tf(new THREE.BoxGeometry(0.03, 0.007, 0.01), 0.033, 0.045, 0.084, 0, 0, -0.1),
    tf(new THREE.BoxGeometry(0.03, 0.007, 0.01), -0.033, 0.045, 0.084, 0, 0, 0.1),
  ]);
  // 머리카락: 위 · 뒤를 덮는 반구
  const hair = new THREE.SphereGeometry(0.1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hair.rotateX(-0.35);
  hair.scale(0.93, 1.05, 1.03);
  const longHair = merge([hair.clone(), tf(new THREE.CapsuleGeometry(0.085, 0.14, 4, 12), 0, -0.07, -0.05, 0, 0, 0, 1.05, 1, 0.6)]);
  const neck = new THREE.CylinderGeometry(0.042, 0.048, 0.12, 10);

  const upperArm = new THREE.CapsuleGeometry(0.047, 0.29 - 0.094, 3, 8);
  const foreArm = new THREE.CapsuleGeometry(0.039, 0.27 - 0.078, 3, 8);
  const hand = merge([new THREE.BoxGeometry(0.075, 0.09, 0.032), tf(new THREE.CapsuleGeometry(0.014, 0.03, 2, 6), 0.035, 0.02, 0.01, 0, 0, -0.6)]);
  const thigh = new THREE.CapsuleGeometry(0.068, 0.43 - 0.136, 3, 8);
  // 정강이: 길이 1 (의자 높이에 맞춰 늘림)
  const shin = new THREE.CylinderGeometry(0.052, 0.042, 1, 10);
  const shoe = merge([tf(new THREE.BoxGeometry(0.095, 0.06, 0.22), 0, 0.03, 0.06), tf(new THREE.SphereGeometry(0.048, 10, 6), 0, 0.03, 0.17, 0, 0, 0, 1, 0.6, 1)]);

  // 의자 (원점 = 바닥, 앞 = +Z): 앉는 판 · 등받이 · 다리 4개
  const chairParts: THREE.BufferGeometry[] = [tf(new THREE.BoxGeometry(0.44, 0.05, 0.42), 0, 0.455, 0), tf(new THREE.BoxGeometry(0.42, 0.34, 0.035), 0, 0.72, -0.2, -0.12)];
  for (const [x, z] of [
    [-0.19, -0.18],
    [0.19, -0.18],
    [-0.19, 0.18],
    [0.19, 0.18],
  ])
    chairParts.push(tf(new THREE.CylinderGeometry(0.014, 0.012, 0.45, 6), x, 0.225, z));
  chairParts.push(tf(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 6), -0.19, 0.66, -0.19, -0.1), tf(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 6), 0.19, 0.66, -0.19, -0.1));
  const chair = merge(chairParts);
  // 높은 의자 (콘트라베이스 · 팀파니): 앉는 높이 0.72
  const stool = merge([tf(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 16), 0, 0.72, 0), tf(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), 0, 0.36, 0), tf(new THREE.TorusGeometry(0.17, 0.012, 6, 16), 0, 0.28, 0, Math.PI / 2), tf(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 16), 0, 0.015, 0)]);

  // 보면대 (원점 = 바닥, 앞판이 -Z(연주자)쪽을 봄): 세 다리 · 기둥 · 기울어진 판
  const standParts: THREE.BufferGeometry[] = [tf(new THREE.CylinderGeometry(0.011, 0.011, 0.9, 6), 0, 0.45, 0)];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    standParts.push(tubeBetween(V(0, 0.16, 0), V(Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2), 0.008, 5));
  }
  standParts.push(tf(new THREE.BoxGeometry(0.46, 0.3, 0.012), 0, 0.98, 0, 0.5), tf(new THREE.BoxGeometry(0.46, 0.03, 0.05), 0, 0.85, -0.06, 0.5));
  const stand = merge(standParts);
  // 악보 (판 위 흰 종이) · 보면대 등 (작은 노란 빛)
  const paper = tf(new THREE.PlaneGeometry(0.42, 0.27), 0, 0.985, -0.012, Math.PI + 0.5, 0, 0);
  paper.rotateY(0); // (앞면 = 연주자 쪽)
  const lamp = merge([tf(new THREE.BoxGeometry(0.11, 0.014, 0.03), 0, 1.15, -0.1, 0.4), tubeBetween(V(0, 1.12, 0.06), V(0, 1.15, -0.08), 0.005, 4)]);

  // 현악기 몸통: 8자 윤곽을 두께 있게 (길이 1)
  const outline = new THREE.Shape();
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const y = i / N;
    const w = fiddleHalfWidth(y);
    if (i === 0) outline.moveTo(w, y);
    else outline.lineTo(w, y);
  }
  for (let i = N; i >= 0; i--) outline.lineTo(-fiddleHalfWidth(i / N), i / N);
  const fiddle = new THREE.ExtrudeGeometry(outline, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.025, bevelSegments: 1, curveSegments: 4 });
  fiddle.translate(0, 0, -0.05);
  // 지판 · 목 · 스크롤 (몸통 길이 1 기준)
  const fiddleNeck = merge([
    tf(new THREE.BoxGeometry(0.075, 0.62, 0.03), 0, 0.92, 0.095, 0.04),
    tf(new THREE.BoxGeometry(0.06, 0.45, 0.07), 0, 1.15, 0.05),
    tf(new THREE.TorusGeometry(0.04, 0.02, 6, 10), 0, 1.42, 0.05, 0, Math.PI / 2),
    tf(new THREE.BoxGeometry(0.1, 0.07, 0.02), 0, 0.2, 0.1), // 줄걸이
    tf(new THREE.BoxGeometry(0.14, 0.012, 0.07), 0, 0.36, 0.12), // 줄받침(브리지)
  ]);
  const fiddleStrings = tf(new THREE.BoxGeometry(0.045, 1.0, 0.004), 0, 0.78, 0.115);
  const endpin = tf(new THREE.CylinderGeometry(0.006, 0.004, 1, 6), 0, -0.5, 0);
  const bowStick = merge([tf(new THREE.CylinderGeometry(0.0045, 0.006, 1, 6), 0, 0.5, 0), tf(new THREE.BoxGeometry(0.018, 0.06, 0.03), 0, 0.03, -0.012)]);
  const bowHair = tf(new THREE.BoxGeometry(0.009, 0.94, 0.002), 0, 0.5, -0.016);

  // 호른 (원점 = 입, 연주 자세 그대로): 오른쪽 앞에 둥근 관, 나팔은 뒤 오른쪽 아래
  const hornParts: THREE.BufferGeometry[] = [
    tf(new THREE.TorusGeometry(0.13, 0.011, 8, 32), -0.13, -0.2, 0.12),
    tf(new THREE.TorusGeometry(0.095, 0.009, 8, 28), -0.13, -0.2, 0.135),
    tf(new THREE.TorusGeometry(0.06, 0.008, 8, 24), -0.13, -0.2, 0.15),
    tubeBetween(V(0, 0, 0), V(-0.05, -0.07, 0.11), 0.006),
    tubeBetween(V(-0.25, -0.27, 0.12), V(-0.27, -0.33, 0.02), 0.016),
  ];
  const hb = bell(0, 0.24, 0.018, 0.155);
  // 나팔: 뒤(-Z) 오른쪽 아래로
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), V(-0.25, -0.3, -0.92).normalize());
  hb.applyQuaternion(q);
  hb.translate(-0.27, -0.33, 0.02);
  hornParts.push(hb);
  // 밸브 3개
  for (let i = 0; i < 3; i++) hornParts.push(tf(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 8), -0.03 - i * 0.028, -0.18, 0.2));
  const horn = merge(hornParts);

  // 트럼펫: 관이 +Z로 0.45, 밸브 3개, 나팔 지름 0.12
  const trumpet = merge([
    tf(new THREE.CylinderGeometry(0.007, 0.007, 0.3, 8), 0, 0, 0.15, Math.PI / 2),
    tf(new THREE.CylinderGeometry(0.007, 0.007, 0.26, 8), 0, -0.05, 0.2, Math.PI / 2),
    tf(new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), 0, -0.025, 0.07, 0, -Math.PI / 2, Math.PI / 2),
    tf(new THREE.BoxGeometry(0.03, 0.07, 0.07), 0, -0.02, 0.16),
    bell(0.3, 0.47, 0.01, 0.06),
  ]);
  // 트롬본: 고정 부분(나팔 · 왼손 잡는 곳)과 움직이는 슬라이드
  const tromboneBody = merge([
    tf(new THREE.CylinderGeometry(0.007, 0.007, 0.55, 8), 0, 0, 0.27, Math.PI / 2),
    tf(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 8), 0.08, 0.05, 0.25, Math.PI / 2),
    tf(new THREE.TorusGeometry(0.04, 0.008, 6, 12, Math.PI), 0.04, 0.025, 0.0, 0, Math.PI / 2, Math.PI / 2),
    tf(bell(0.4, 0.62, 0.012, 0.11), 0.08, 0.05, 0),
  ]);
  const tromboneSlide = merge([
    tf(new THREE.CylinderGeometry(0.009, 0.009, 0.6, 8), 0, 0, 0.3, Math.PI / 2),
    tf(new THREE.CylinderGeometry(0.009, 0.009, 0.6, 8), 0, -0.09, 0.3, Math.PI / 2),
    tf(new THREE.TorusGeometry(0.045, 0.009, 6, 12, Math.PI), 0, -0.045, 0.6, 0, -Math.PI / 2, Math.PI / 2),
    tf(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6), 0, -0.045, 0.12),
  ]);

  // 목관: 원점 = 리드(입), 관이 +Z
  const tube = (len: number, r0: number, r1: number, bellR: number, bellLen: number): THREE.BufferGeometry =>
    merge([tf(new THREE.CylinderGeometry(r1, r0, len, 10), 0, 0, len / 2, Math.PI / 2), bell(len - 0.01, len + bellLen, r1, bellR, 12)]);
  const oboe = merge([tf(new THREE.CylinderGeometry(0.003, 0.004, 0.05, 6), 0, 0, 0.025, Math.PI / 2), tf(tube(0.55, 0.009, 0.013, 0.026, 0.05), 0, 0, 0.05)]);
  const clarinet = merge([tf(new THREE.CylinderGeometry(0.008, 0.011, 0.07, 8), 0, 0, 0.035, Math.PI / 2), tf(tube(0.55, 0.012, 0.012, 0.04, 0.07), 0, 0, 0.07)]);
  const flute = tf(new THREE.CylinderGeometry(0.0095, 0.0095, 0.67, 10), 0, 0, 0.27, Math.PI / 2);
  const bassoon = merge([
    tubeBetween(V(0, 0, 0), V(0.02, -0.08, 0.12), 0.004, 5), // 보컬(가는 관)
    tf(new THREE.CylinderGeometry(0.022, 0.024, 1.25, 10), 0.02, -0.15, 0.12),
    tf(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 10), 0.065, -0.38, 0.12),
    tf(new THREE.BoxGeometry(0.09, 0.08, 0.05), 0.04, -0.8, 0.12),
  ]);
  // 은색 키 (목관 위 고리 몇 개, 관 축 +Z)
  const keyRings: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) keyRings.push(tf(new THREE.TorusGeometry(0.014, 0.0025, 4, 10), 0, 0, 0.14 + i * 0.07));
  const keysSilver = merge(keyRings);

  // 팀파니: 구리 솥 + 가죽 + 다리 (원점 = 바닥 가운데, 반지름 1 → 크기로 늘림)
  const kettlePts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    kettlePts.push(new THREE.Vector2(Math.sin(t * Math.PI * 0.5) * 1.0 + 0.001, 0.86 - Math.cos(t * Math.PI * 0.5) * 0.42));
  }
  const legs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    legs.push(tubeBetween(V(Math.sin(a) * 0.6, 0.5, Math.cos(a) * 0.6), V(Math.sin(a) * 0.75, 0, Math.cos(a) * 0.75), 0.03, 5));
  }
  const kettle = merge([new THREE.LatheGeometry(kettlePts, 28), tf(new THREE.TorusGeometry(1.0, 0.03, 6, 28), 0, 0.86, 0, Math.PI / 2), ...legs]);
  const drumHead = tf(new THREE.CircleGeometry(0.99, 28), 0, 0.865, 0, -Math.PI / 2);
  const mallet = tf(new THREE.CylinderGeometry(0.006, 0.007, 1, 6), 0, 0.5, 0);
  const malletHead = new THREE.SphereGeometry(0.028, 10, 8);

  // 그랜드 피아노 (원점 = 건반 가운데 바닥, 몸체가 +Z로 1.8m)
  const pShape = new THREE.Shape();
  pShape.moveTo(-0.75, 0);
  pShape.lineTo(0.75, 0);
  pShape.lineTo(0.75, 1.75);
  pShape.quadraticCurveTo(0.7, 1.9, 0.45, 1.85);
  pShape.quadraticCurveTo(-0.1, 1.2, -0.65, 0.9);
  pShape.quadraticCurveTo(-0.78, 0.75, -0.75, 0.4);
  pShape.lineTo(-0.75, 0);
  const caseG = new THREE.ExtrudeGeometry(pShape, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2, curveSegments: 12 });
  caseG.rotateX(Math.PI / 2); // 모양 XY → XZ (위로 두께)
  caseG.translate(0, 0.98, 0.12);
  const pLegs: THREE.BufferGeometry[] = [];
  for (const [x, z] of [
    [-0.65, 0.3],
    [0.65, 0.3],
    [0.5, 1.6],
  ])
    pLegs.push(tf(new THREE.CylinderGeometry(0.05, 0.035, 0.66, 8), x, 0.33, z));
  const pianoCase = merge([caseG, ...pLegs, tf(new THREE.BoxGeometry(1.5, 0.08, 0.24), 0, 0.68, 0.02)]);
  const lidG = new THREE.ExtrudeGeometry(pShape, { depth: 0.02, bevelEnabled: false, curveSegments: 12 });
  lidG.rotateX(Math.PI / 2);
  // 뚜껑: 오른쪽 긴 변(x=0.75)을 경첩으로 (원점 = 경첩선) → 연주 때 Z축 회전으로 열림
  lidG.translate(-0.75, 0, 0.12);
  const pianoLid = lidG;
  const pianoKeys = merge([tf(new THREE.BoxGeometry(1.3, 0.025, 0.15), 0, 0.735, -0.01)]);
  const bench = merge([tf(new THREE.BoxGeometry(0.62, 0.07, 0.34), 0, 0.48, 0), ...[-0.27, 0.27].flatMap((x) => [tf(new THREE.BoxGeometry(0.04, 0.45, 0.3), x, 0.22, 0)])]);

  cached = {
    torso, shirt, head, face, hair, longHair, neck, upperArm, foreArm, hand, thigh, shin, shoe, chair, stool, stand, paper, lamp,
    fiddle, fiddleNeck, fiddleStrings, endpin, bowStick, bowHair, horn, trumpet, tromboneBody, tromboneSlide,
    oboe, clarinet, flute, bassoon, keysSilver, kettle, drumHead, mallet, malletHead, pianoCase, pianoLid, pianoKeys, bench,
  };
  return cached;
}

// ---------------------------------------------------------------------------
// 무늬 (캔버스로 그림)
// ---------------------------------------------------------------------------

/** 윤나는 나무 바닥: 긴 널빤지 + 결 */
export function woodFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const planks = 16;
  const ph = 512 / planks;
  for (let i = 0; i < planks; i++) {
    const l = 30 + ((i * 37) % 13);
    g.fillStyle = `hsl(${24 + ((i * 5) % 7)}, 52%, ${l}%)`;
    g.fillRect(0, i * ph, 512, ph);
    // 결
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(40,18,6,${0.05 + Math.random() * 0.1})`;
      g.lineWidth = 1;
      g.beginPath();
      const y0 = i * ph + Math.random() * ph;
      g.moveTo(0, y0);
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y0 + Math.sin(x * 0.02 + k) * 2);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(0, i * ph, 512, 1.5);
    const cut = ((i * 173) % 400) + 40;
    g.fillRect(cut, i * ph, 1.5, ph);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** 세로 나무 벽판 무늬 */
export function wallPanelTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0, '#5a3218');
  grad.addColorStop(0.5, '#7a4523');
  grad.addColorStop(1, '#55301a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 256);
  for (let k = 0; k < 40; k++) {
    g.strokeStyle = `rgba(30,12,4,${0.05 + Math.random() * 0.12})`;
    g.beginPath();
    const x0 = Math.random() * 128;
    g.moveTo(x0, 0);
    for (let y = 0; y <= 256; y += 16) g.lineTo(x0 + Math.sin(y * 0.05 + k) * 3, y);
    g.stroke();
  }
  // 흡음 홈
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 16; x < 128; x += 24) g.fillRect(x, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 빛줄기(아래로 갈수록 옅어짐) */
export function beamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.08, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** 둥근 빛 알갱이 (먼지 · 조명 번짐) */
export function dotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,240,210,0.6)');
  grad.addColorStop(1, 'rgba(255,220,180,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 피아노 건반 (흰 건반 + 검은 건반) */
export function keysTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4efe4';
  g.fillRect(0, 0, 512, 32);
  const n = 52;
  const w = 512 / n;
  g.fillStyle = '#888';
  for (let i = 0; i < n; i++) g.fillRect(i * w, 0, 1, 32);
  g.fillStyle = '#111';
  for (let i = 0; i < n; i++) {
    const k = i % 7;
    if (k === 2 || k === 6) continue;
    g.fillRect(i * w + w * 0.65, 0, w * 0.7, 20);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
