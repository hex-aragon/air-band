// 지휘 도형 (2 · 3 · 4박): 박 점 위치 · 튀어 오르는 곡선 · 작은 "박자 공부" 그림
//
// [한눈에 보기]
//   지휘자 시점 = 화면 그대로. 단위 좌표: x 오른쪽 +, y 아래 +
//   박 점 P[i]와, i → i+1로 갈 때 튀어 오르는 곡선의 조절점 C[i]
//   drawBeatFigure(): 구석에 작게 — 도형 + 지금 박 번호(크게 빛남) + "강 약 약" 세기 + 공
export type Pt = { x: number; y: number };

export const PATTERNS: Record<number, { P: Pt[]; C: Pt[]; arrows: string[] }> = {
  2: {
    P: [{ x: 0, y: 0.55 }, { x: 0.45, y: 0.25 }],
    C: [{ x: 0.3, y: -0.25 }, { x: 0.1, y: -0.8 }],
    arrows: ['1 ↓', '2 ↗'],
  },
  3: {
    P: [{ x: 0, y: 0.55 }, { x: 0.72, y: 0.32 }, { x: 0.1, y: -0.15 }],
    C: [{ x: 0.2, y: -0.15 }, { x: 0.75, y: -0.35 }, { x: 0.02, y: -0.75 }],
    arrows: ['1 ↓', '2 →', '3 ↑'],
  },
  4: {
    P: [{ x: 0, y: 0.55 }, { x: -0.72, y: 0.32 }, { x: 0.72, y: 0.32 }, { x: 0.08, y: -0.2 }],
    C: [{ x: -0.15, y: -0.25 }, { x: -0.25, y: -0.1 }, { x: 0.75, y: -0.35 }, { x: 0.02, y: -0.75 }],
    arrows: ['1 ↓', '2 ←', '3 →', '4 ↑'],
  },
};

/** 박자별 세기: 1박은 강, 4박의 3박은 중강 */
export const ACCENTS: Record<number, string[]> = { 2: ['강', '약'], 3: ['강', '약', '약'], 4: ['강', '약', '중강', '약'] };

export function bezier(a: Pt, c: Pt, b: Pt, u: number): Pt {
  const v = 1 - u;
  return { x: v * v * a.x + 2 * v * u * c.x + u * u * b.x, y: v * v * a.y + 2 * v * u * c.y + u * u * b.y };
}

/**
 * 구석의 작은 박자 그림. (x, y) = 왼쪽 위, size = 한 변.
 * j = 지금 박의 마디 안 번호(0부터, 모르면 -1), frac = 그 박 안에서 지난 비율(0~1)
 */
export function drawBeatFigure(g: CanvasRenderingContext2D, x: number, y: number, size: number, meter: number, j: number, frac: number): void {
  const pat = PATTERNS[meter] ?? PATTERNS[4];
  const { P, C } = pat;
  const n = P.length;
  g.save();
  g.fillStyle = 'rgba(15, 17, 21, 0.78)';
  g.strokeStyle = '#262a33';
  g.lineWidth = 1;
  roundRect(g, x, y, size, size + 34, 10);
  g.fill();
  g.stroke();
  const s = size * 0.36;
  const cx = x + size / 2;
  const cy = y + size * 0.46;
  const X = (p: Pt) => cx + p.x * s;
  const Y = (p: Pt) => cy + p.y * s;
  g.font = `600 ${Math.round(size * 0.085)}px system-ui, sans-serif`;
  g.fillStyle = '#8b93a1';
  g.textAlign = 'left';
  g.fillText(`${meter}박자 지휘`, x + 8, y + 16);
  // 도형
  g.strokeStyle = 'rgba(147, 197, 253, 0.45)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = P[i];
    const b = P[(i + 1) % n];
    g.moveTo(X(a), Y(a));
    g.quadraticCurveTo(X(C[i]), Y(C[i]), X(b), Y(b));
  }
  g.stroke();
  // 박 점: 지금 박은 노랗게 크게
  const r0 = Math.max(7, size * 0.06);
  for (let i = 0; i < n; i++) {
    const now = i === j;
    const pulse = now ? 1 + 0.35 * Math.max(0, 1 - frac * 3) : 1;
    g.fillStyle = now ? '#facc15' : 'rgba(42, 47, 58, 0.95)';
    g.beginPath();
    g.arc(X(P[i]), Y(P[i]), r0 * pulse, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = now ? '#111' : '#c7ccd6';
    g.font = `800 ${Math.round(r0 * 1.2)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText(String(i + 1), X(P[i]), Y(P[i]) + r0 * 0.42);
  }
  // 공
  if (j >= 0) {
    const next = (j + 1) % n;
    const u = frac + 0.15 * Math.sin(2 * Math.PI * frac);
    const pos = bezier(P[j], C[j], P[next], Math.max(0, Math.min(1, u)));
    g.fillStyle = '#fde68a';
    g.beginPath();
    g.arc(X(pos), Y(pos), r0 * 0.55, 0, Math.PI * 2);
    g.fill();
  }
  // 세기: 1 2 3 (강 약 약)
  const acc = ACCENTS[meter] ?? ACCENTS[4];
  const by = y + size + 10;
  const w = (size - 16) / n;
  for (let i = 0; i < n; i++) {
    const now = i === j;
    const bx = x + 8 + w * i + w / 2;
    g.textAlign = 'center';
    g.fillStyle = now ? '#facc15' : i === 0 ? '#e8eaef' : '#8b93a1';
    g.font = `${now ? 800 : 600} ${Math.round(size * (i === 0 ? 0.13 : 0.11))}px system-ui, sans-serif`;
    g.fillText(String(i + 1), bx, by + 4);
    g.font = `600 ${Math.round(size * 0.075)}px system-ui, sans-serif`;
    g.fillText(acc[i], bx, by + 20);
  }
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
