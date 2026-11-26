// 검도 게임 3D 장면 (three.js): 밤의 돌길 · 석등, 다가오는 몬스터, 내 죽도와 베기 효과
//
// [한눈에 보기]
//   게임 규칙은 main.ts가 정하고, 이 파일은 그리기만 한다.
//     sync(몬스터 목록)  : 몬스터 위치(거리) · 요구 기술 표지판 · 발밑 고리(칠 거리면 초록)
//     setAim(h, e)       : 죽도가 스틱 방향을 따라 움직임
//     slash(기술)        : 기술별 베기 동작 + 빛 궤적
//     burst(몬스터)      : 쓰러뜨린 몬스터 터짐 효과
//   몬스터 모양은 상자 · 구 · 원뿔로 만든 단순한 것 (슬라임 · 도깨비 · 유령 · 대장).

import * as THREE from 'three';
import { TECH_INFO, type Tech } from './swing';

export type MonsterKind = 'slime' | 'oni' | 'ghost' | 'boss';

/** 게임이 넘겨주는 몬스터 상태 */
export interface MonsterView {
  id: number;
  kind: MonsterKind;
  /** 남은 기술 (첫 번째가 지금 쳐야 할 기술) */
  seq: Tech[];
  /** 처음 기술 수 (대장 표지판에 진행 표시) */
  total: number;
  /** 나와의 거리 (m) */
  dist: number;
  /** 좌우 위치 (m) */
  x: number;
  /** 칠 수 있는 거리 안인지 */
  inRange: boolean;
  /** 맞고 움찔하는 중 (ms 시각) */
  flinchAt: number;
}

interface MonsterObj {
  group: THREE.Group;
  body: THREE.Object3D;
  sign: THREE.Sprite;
  signKey: string;
  ring: THREE.Mesh;
  kind: MonsterKind;
  bornAt: number;
}

interface Particle {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  born: number;
  life: number;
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

export class KendoScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.05, 80);
  private monsters = new Map<number, MonsterObj>();
  private sword = new THREE.Group();
  private swordPivot = new THREE.Group();
  private aim = { h: 0, e: 0 };
  private cur = { yaw: 0, pitch: 0, roll: 0, push: 0 };
  private anim: { tech: Tech; at: number; power: number } | null = null;
  private trail: THREE.Mesh;
  private trailMat: THREE.MeshBasicMaterial;
  private particles: Particle[] = [];
  private w = 1;
  private h = 1;
  private shakeUntil = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.fog = new THREE.FogExp2(0x0b1020, 0.055);
    this.camera.position.set(0, 1.6, 0.6);
    this.camera.lookAt(0, 1.2, -8);

    this.scene.add(new THREE.HemisphereLight(0x8fa6ff, 0x1a1208, 0.55));
    const moonLight = new THREE.DirectionalLight(0xbfd0ff, 0.9);
    moonLight.position.set(-6, 12, -10);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(1024, 1024);
    Object.assign(moonLight.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
    this.scene.add(moonLight);

    this.buildWorld();
    this.buildSword();
    this.trailMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.trail = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.35, 40, 1, 0, Math.PI * 0.75), this.trailMat);
    this.trail.position.set(0, 1.35, -1.2);
    this.scene.add(this.trail);

    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.renderer.setAnimationLoop(this.frame);
  }

  // -------------------------------------------------------------------------
  // 배경: 돌길 · 풀밭 · 석등 · 나무 · 달 · 별
  // -------------------------------------------------------------------------
  private buildWorld(): void {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x18241a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5b5f66, roughness: 0.9 });
    for (let i = 0; i < 26; i++) {
      for (const x of [-1.05, 0, 1.05]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(1, 0.08, 1.1), stoneMat);
        s.position.set(x + (Math.random() - 0.5) * 0.05, 0.03, -i * 1.2 + 0.4);
        s.rotation.y = (Math.random() - 0.5) * 0.06;
        s.receiveShadow = true;
        this.scene.add(s);
      }
    }
    // 석등: 길 양옆, 따뜻한 불빛
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0x7d7f86, roughness: 0.85 });
    const glowMat = new THREE.MeshStandardMaterial({ color: 0xffb35c, emissive: 0xff9a3c, emissiveIntensity: 2.2 });
    for (let i = 0; i < 5; i++) {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.9, 8), lanternMat);
        base.position.y = 0.45;
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.42), lanternMat);
        box.position.y = 1.05;
        const light = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.44), glowMat);
        light.position.y = 1.05;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 4), lanternMat);
        roof.position.y = 1.37;
        roof.rotation.y = Math.PI / 4;
        g.add(base, box, light, roof);
        g.position.set(side * 2.6, 0, -2.5 - i * 5.5);
        g.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : undefined));
        this.scene.add(g);
        if (i < 3) {
          const pl = new THREE.PointLight(0xff9a3c, 6, 7, 1.6);
          pl.position.set(side * 2.6, 1.1, -2.5 - i * 5.5);
          this.scene.add(pl);
        }
      }
    }
    // 나무 (어두운 원뿔)
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x0f2418, roughness: 1 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 1 });
    for (let i = 0; i < 40; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (4.5 + Math.random() * 10);
      const z = -Math.random() * 40 + 2;
      const hgt = 3 + Math.random() * 4;
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.9 + Math.random() * 0.8, hgt, 7), treeMat);
      t.position.set(x, hgt / 2 + 0.6, z);
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.8, 6), trunkMat);
      tr.position.set(x, 0.4, z);
      this.scene.add(t, tr);
    }
    // 달 · 별
    const moon = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf3f0dc, fog: false }));
    moon.position.set(-9, 13, -38);
    this.scene.add(moon);
    const starGeo = new THREE.BufferGeometry();
    const pts: number[] = [];
    for (let i = 0; i < 500; i++) pts.push((Math.random() - 0.5) * 120, 8 + Math.random() * 40, -30 - Math.random() * 30);
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, fog: false })));
  }

  /** 죽도: 대나무 몸통 · 코등이(동그란 막이) · 손잡이. 화면 오른쪽 아래에서 앞으로 뻗음 */
  private buildSword(): void {
    const bamboo = new THREE.MeshStandardMaterial({ color: 0xd8c08a, roughness: 0.6 });
    const leather = new THREE.MeshStandardMaterial({ color: 0xece4d2, roughness: 0.8 });
    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 1.05, 10), bamboo);
    blade.position.y = 0.62;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.06, 10), leather);
    tip.position.y = 1.16;
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 1.0, 4), new THREE.MeshBasicMaterial({ color: 0x222222 }));
    string.position.set(0, 0.62, 0.018);
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 }));
    tsuba.position.y = 0.09;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10), leather);
    grip.position.y = -0.04;
    this.sword.add(blade, tip, string, tsuba, grip);
    this.swordPivot.add(this.sword);
    this.swordPivot.position.set(0.18, 1.08, 0.05);
    this.scene.add(this.swordPivot);
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.w = r.width;
    this.h = r.height;
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.fov = this.camera.aspect < 1 ? 78 : 62;
    this.camera.updateProjectionMatrix();
  }

  // -------------------------------------------------------------------------
  // 공개 API
  // -------------------------------------------------------------------------
  setAim(h: number, e: number): void {
    this.aim = { h, e };
  }

  slash(tech: Tech, power: number): void {
    this.anim = { tech, at: performance.now(), power };
    const c = new THREE.Color(TECH_INFO[tech].color);
    this.trailMat.color.copy(c);
  }

  shake(): void {
    this.shakeUntil = performance.now() + 260;
  }

  /** 게임 상태대로 몬스터를 맞춘다 (새로 생긴 건 만들고, 사라진 건 지운다) */
  sync(list: MonsterView[]): void {
    const now = performance.now();
    const alive = new Set<number>();
    for (const m of list) {
      alive.add(m.id);
      let o = this.monsters.get(m.id);
      if (!o) {
        o = this.makeMonster(m);
        this.monsters.set(m.id, o);
      }
      const key = `${m.seq.join(',')}|${m.inRange}`;
      if (key !== o.signKey) {
        o.signKey = key;
        (o.sign.material as THREE.SpriteMaterial).map?.dispose();
        (o.sign.material as THREE.SpriteMaterial).map = signTexture(m);
        (o.sign.material as THREE.SpriteMaterial).needsUpdate = true;
      }
      const t = (now - o.bornAt) / 1000;
      const flinch = Math.max(0, 1 - (now - m.flinchAt) / 300);
      o.group.position.set(m.x + Math.sin(t * 1.7 + m.id) * 0.15, 0, -m.dist - flinch * 0.4);
      // 몬스터마다 걷는 모양
      if (o.kind === 'slime') {
        const b = Math.abs(Math.sin(t * 5));
        o.body.position.y = 0.35 + b * 0.3;
        o.body.scale.set(1 + (1 - b) * 0.15, 0.8 + b * 0.25, 1 + (1 - b) * 0.15);
      } else if (o.kind === 'ghost') {
        o.body.position.y = 0.6 + Math.sin(t * 2.4) * 0.15;
        o.body.rotation.z = Math.sin(t * 1.8) * 0.12;
      } else {
        o.body.position.y = Math.abs(Math.sin(t * 6)) * 0.06;
        o.body.rotation.z = Math.sin(t * 6) * 0.06;
      }
      o.body.rotation.x = -flinch * 0.5;
      const ringMat = o.ring.material as THREE.MeshBasicMaterial;
      ringMat.color.set(m.inRange ? 0x4ade80 : 0xffffff);
      ringMat.opacity = m.inRange ? 0.85 : 0.18;
    }
    for (const [id, o] of this.monsters) {
      if (alive.has(id)) continue;
      this.scene.remove(o.group);
      this.monsters.delete(id);
    }
  }

  /** 쓰러뜨림: 그 자리에서 조각이 튄다 */
  burst(m: MonsterView, tech: Tech): void {
    const color = new THREE.Color(TECH_INFO[tech].color);
    const at = new THREE.Vector3(m.x, 1.1, -m.dist);
    const geo = new THREE.TetrahedronGeometry(0.08);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 3 ? color : 0xffffff, transparent: true });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(at);
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const sp = 2 + Math.random() * 4;
      this.particles.push({ mesh, v: new THREE.Vector3(Math.cos(a) * sp * 0.6, up * sp, Math.sin(a) * sp * 0.6 - 1), born: performance.now(), life: 700 + Math.random() * 300 });
      this.scene.add(mesh);
    }
  }

  /** 3D 위치 → 화면 좌표 (글자 띄우기용) */
  screenOf(m: { x: number; dist: number }, y = 2.2): { x: number; y: number } {
    const v = new THREE.Vector3(m.x, y, -m.dist).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }

  // -------------------------------------------------------------------------
  // 몬스터 만들기
  // -------------------------------------------------------------------------
  private makeMonster(m: MonsterView): MonsterObj {
    const group = new THREE.Group();
    const body = new THREE.Group();
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff6a0 });
    const eye = (x: number, y: number, z: number, r = 0.06) => {
      const e = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), eyeMat);
      e.position.set(x, y, z);
      return e;
    };
    const hue = { slime: 0x34d399, oni: 0xdc2626, ghost: 0xc7d2fe, boss: 0x7c3aed }[m.kind];
    const skin = new THREE.MeshStandardMaterial({ color: hue, roughness: 0.5, emissive: hue, emissiveIntensity: 0.15 });
    let signY = 2.1;
    if (m.kind === 'slime') {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), new THREE.MeshStandardMaterial({ color: hue, roughness: 0.2, transparent: true, opacity: 0.88, emissive: hue, emissiveIntensity: 0.25 }));
      body.add(b, eye(-0.16, 0.12, 0.44), eye(0.16, 0.12, 0.44));
      signY = 1.6;
    } else if (m.kind === 'ghost') {
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 20, 1, true), new THREE.MeshStandardMaterial({ color: hue, transparent: true, opacity: 0.7, side: THREE.DoubleSide, emissive: hue, emissiveIntensity: 0.4 }));
      b.rotation.x = Math.PI;
      b.position.y = 0.6;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), b.material);
      head.position.y = 1.25;
      body.add(b, head, eye(-0.14, 1.3, 0.36, 0.07), eye(0.14, 1.3, 0.36, 0.07));
      signY = 2.4;
    } else {
      const big = m.kind === 'boss' ? 1.45 : 1;
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.75 * big, 0.9 * big, 0.5 * big), skin);
      torso.position.y = 0.95 * big;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32 * big, 20, 14), skin);
      head.position.y = 1.65 * big;
      const hornMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e0, roughness: 0.4 });
      const horn1 = new THREE.Mesh(new THREE.ConeGeometry(0.07 * big, 0.3 * big, 8), hornMat);
      horn1.position.set(-0.15 * big, 1.95 * big, 0);
      horn1.rotation.z = 0.3;
      const horn2 = horn1.clone();
      horn2.position.x = 0.15 * big;
      horn2.rotation.z = -0.3;
      const legMat = new THREE.MeshStandardMaterial({ color: 0x1f1f25, roughness: 0.8 });
      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.22 * big, 0.55 * big, 0.25 * big), legMat);
      leg1.position.set(-0.2 * big, 0.28 * big, 0);
      const leg2 = leg1.clone();
      leg2.position.x = 0.2 * big;
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * big, 0.11 * big, 1.0 * big, 8), new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 0.8 }));
      club.position.set(0.55 * big, 1.1 * big, 0.1);
      club.rotation.z = -0.5;
      body.add(torso, head, horn1, horn2, leg1, leg2, club, eye(-0.11 * big, 1.7 * big, 0.28 * big), eye(0.11 * big, 1.7 * big, 0.28 * big));
      if (m.kind === 'boss') {
        const armor = new THREE.Mesh(new THREE.BoxGeometry(0.85 * big, 0.4 * big, 0.55 * big), new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.7, roughness: 0.3 }));
        armor.position.y = 1.15 * big;
        body.add(armor);
      }
      signY = 2.25 * big;
    }
    body.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : undefined));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(m), depthTest: false, transparent: true }));
    sign.scale.set(m.kind === 'boss' ? 1.9 : 1.1, m.kind === 'boss' ? 0.75 : 0.62, 1);
    sign.position.y = signY + 0.35;
    sign.renderOrder = 10;
    group.add(body, ring, sign);
    this.scene.add(group);
    return { group, body, sign, signKey: '', ring, kind: m.kind, bornAt: performance.now() };
  }

  // -------------------------------------------------------------------------
  // 매 프레임
  // -------------------------------------------------------------------------
  private frame = (): void => {
    if (this.canvas.hidden || document.hidden) return;
    if (this.w < 2) this.resize();
    const now = performance.now();
    // 카메라 흔들림 (맞았을 때)
    const sh = now < this.shakeUntil ? ((this.shakeUntil - now) / 260) * 0.06 : 0;
    this.camera.position.set((Math.random() - 0.5) * sh, 1.6 + (Math.random() - 0.5) * sh, 0.6);
    this.camera.lookAt(0, 1.2, -8);

    // 죽도: 평소엔 스틱 방향을 따라 앞을 겨눔(중단 자세), 기술을 쓰면 기술 동작
    let target = { yaw: clamp(this.aim.h, -50, 50) * DEG * 0.6, pitch: (-70 + clamp(this.aim.e, -30, 60) * 0.6) * DEG, roll: 0, push: 0 };
    let trailOn = 0;
    if (this.anim) {
      const k = (now - this.anim.at) / 260;
      if (k >= 1) this.anim = null;
      else {
        const s = Math.sin(Math.min(1, k) * Math.PI);
        const u = easeOut(Math.min(1, k * 1.6));
        switch (this.anim.tech) {
          case 'men':
            target = { yaw: 0, pitch: (-10 - 70 * u) * DEG, roll: 0, push: 0.1 * s };
            this.trail.rotation.set(0, Math.PI / 2, Math.PI * 0.4);
            break;
          case 'kote':
            target = { yaw: (-10 - 15 * u) * DEG, pitch: (-25 - 50 * u) * DEG, roll: 0.3, push: 0.05 * s };
            this.trail.rotation.set(0, Math.PI / 2.4, Math.PI * 0.2);
            break;
          case 'do':
            target = { yaw: (40 - 90 * u) * DEG, pitch: -80 * DEG, roll: 1.2, push: 0.05 * s };
            this.trail.rotation.set(-Math.PI / 2, 0, Math.PI * 0.1);
            break;
          case 'tsuki':
            target = { yaw: 0, pitch: -88 * DEG, roll: 0, push: 0.55 * s };
            this.trail.rotation.set(0, 0, 0);
            break;
        }
        trailOn = this.anim.tech === 'tsuki' ? 0 : s * (0.4 + 0.5 * this.anim.power);
      }
    }
    const f = this.anim ? 0.55 : 0.2;
    this.cur.yaw += (target.yaw - this.cur.yaw) * f;
    this.cur.pitch += (target.pitch - this.cur.pitch) * f;
    this.cur.roll += (target.roll - this.cur.roll) * f;
    this.cur.push += (target.push - this.cur.push) * f;
    // 죽도 그룹의 +y = 칼끝 방향. pitch -90° = 정면으로 수평
    this.swordPivot.rotation.set(0, 0, 0);
    this.swordPivot.rotateY(this.cur.yaw);
    this.swordPivot.rotateX(this.cur.pitch);
    this.swordPivot.rotateY(this.cur.roll);
    this.swordPivot.position.set(0.18 - this.cur.yaw * 0.1, 1.08, 0.05 - this.cur.push);
    this.trailMat.opacity += (trailOn * 0.8 - this.trailMat.opacity) * 0.5;

    // 조각
    const dt = 1 / 60;
    this.particles = this.particles.filter((p) => {
      const age = now - p.born;
      if (age > p.life) {
        this.scene.remove(p.mesh);
        return false;
      }
      p.v.y -= 9 * dt;
      p.mesh.position.addScaledVector(p.v, dt);
      p.mesh.rotation.x += 0.2;
      p.mesh.rotation.y += 0.15;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - age / p.life;
      return true;
    });
    this.renderer.render(this.scene, this.camera);
  };
}

// ---------------------------------------------------------------------------
// 표지판: 쳐야 할 기술 (색 · 한자 · 이름 · 화살표). 대장은 남은 순서까지
// ---------------------------------------------------------------------------
function signTexture(m: MonsterView): THREE.CanvasTexture {
  const boss = m.kind === 'boss';
  const c = document.createElement('canvas');
  c.width = boss ? 512 : 256;
  c.height = boss ? 200 : 144;
  const g = c.getContext('2d')!;
  const now = m.seq[0];
  if (!now) return new THREE.CanvasTexture(c);
  const drawChip = (tech: Tech, x: number, y: number, w: number, h: number, main: boolean) => {
    const info = TECH_INFO[tech];
    g.fillStyle = main ? info.color : 'rgba(30,30,40,0.85)';
    g.strokeStyle = main && m.inRange ? '#ffffff' : info.color;
    g.lineWidth = main && m.inRange ? 8 : 4;
    g.beginPath();
    g.roundRect(x, y, w, h, 18);
    g.fill();
    g.stroke();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = `900 ${Math.round(h * 0.42)}px system-ui, "Noto Sans KR", sans-serif`;
    g.fillText(`${info.arrow} ${info.name}`, x + w / 2, y + h * 0.52);
    g.font = `700 ${Math.round(h * 0.24)}px system-ui, "Noto Sans KR", sans-serif`;
    g.fillText(info.hanja, x + w / 2, y + h * 0.86);
  };
  if (!boss) drawChip(now, 8, 8, c.width - 16, c.height - 16, true);
  else {
    const done = m.total - m.seq.length;
    g.fillStyle = '#fff';
    g.font = '800 28px system-ui, "Noto Sans KR", sans-serif';
    g.textAlign = 'center';
    g.fillText(`대장 ${done} / ${m.total}`, c.width / 2, 30);
    const show = m.seq.slice(0, 3);
    const w = 150;
    show.forEach((t, i) => drawChip(t, 10 + i * (w + 12), 44, w, 146, i === 0));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}
function easeOut(x: number): number {
  return 1 - (1 - x) ** 3;
}
