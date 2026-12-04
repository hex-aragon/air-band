// 곡 전체 지도 (내 클래식 파일): 구간 · 세기 곡선 · 마디 번호 · 절정 · 느려짐 · 지금 위치를 한 줄에
//
// [한눈에 보기]
//   가로 = 녹음 시간 (곡 처음 ~ 끝). 맨 위 띠 = 구간 (파랑 여리게 · 초록 보통 · 주황 세게, 글자 A · B · C …)
//   가운데 = 세기 곡선 (마디마다), ★ 절정, "rit." 느려짐, "𝄐" 늘임표, "<" 점점 세게
//   아래 = 마디 번호. 흰 세로줄 = 지금, 초록 삼각형 = 시작 위치 (연주 전 누르면 그 마디부터)
import type { Layout, RecAnalysis, SectionKind } from './classical';

export const SECTION_COLOR: Record<SectionKind, string> = { quiet: '#3b82f6', mid: '#14b8a6', loud: '#f97316' };

export class Timeline {
  constructor(
    private a: RecAnalysis,
    private L: Layout,
  ) {}

  private xOfMs(ms: number, w: number): number {
    const pad = 10;
    return pad + (ms / Math.max(1, this.a.durationMs)) * (w - 2 * pad);
  }

  private msOfBar(i: number): number {
    const bars = this.L.bars;
    if (i < bars.length) return bars[i].startMs;
    return this.a.beats[this.a.beats.length - 1] ?? this.a.durationMs;
  }

  /** 화면 x → 가장 가까운 마디의 첫 박 번호 */
  beatAtX(x: number, w: number): number {
    let best = 0;
    let bestD = Infinity;
    this.L.bars.forEach((b, i) => {
      const d = Math.abs(this.xOfMs(b.startMs, w) - x);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return this.L.bars[best]?.beat ?? 0;
  }

  /** beatMs: 지금 녹음 위치(ms, 모르면 NaN). startMs: 시작 위치 */
  draw(g: CanvasRenderingContext2D, w: number, h: number, nowMs: number, startMs: number): void {
    const { bars, sections, cues } = this.L;
    g.fillStyle = '#0b0d12';
    g.fillRect(0, 0, w, h);
    const bandH = Math.min(22, h * 0.2);
    const top = bandH + 4;
    const bottom = h - 18;
    // 구간 띠
    g.font = '700 12px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (const s of sections) {
      const x0 = this.xOfMs(this.msOfBar(s.bar0), w);
      const x1 = this.xOfMs(this.msOfBar(s.bar1), w);
      g.fillStyle = SECTION_COLOR[s.kind];
      g.globalAlpha = 0.85;
      g.fillRect(x0, 2, Math.max(1, x1 - x0 - 1), bandH);
      g.globalAlpha = 1;
      if (x1 - x0 > 18) {
        g.fillStyle = '#0b0d12';
        g.textAlign = 'center';
        const text = x1 - x0 > 110 ? s.label : s.label.split(' · ')[0];
        g.fillText(text, (x0 + x1) / 2, 2 + bandH / 2 + 1);
      }
    }
    // 세기 곡선 (구간 색으로 채움)
    if (bars.length) {
      const yOf = (v: number) => bottom - v * (bottom - top - 4);
      for (const s of sections) {
        g.fillStyle = SECTION_COLOR[s.kind];
        g.globalAlpha = 0.35;
        g.beginPath();
        g.moveTo(this.xOfMs(this.msOfBar(s.bar0), w), bottom);
        for (let i = s.bar0; i < Math.min(s.bar1, bars.length); i++) g.lineTo(this.xOfMs(bars[i].startMs, w), yOf(bars[i].loud));
        g.lineTo(this.xOfMs(this.msOfBar(s.bar1), w), yOf(bars[Math.min(s.bar1, bars.length) - 1]?.loud ?? 0));
        g.lineTo(this.xOfMs(this.msOfBar(s.bar1), w), bottom);
        g.closePath();
        g.fill();
      }
      g.globalAlpha = 1;
      g.strokeStyle = '#e8eaef';
      g.lineWidth = 1.2;
      g.beginPath();
      bars.forEach((b, i) => (i ? g.lineTo(this.xOfMs(b.startMs, w), yOf(b.loud)) : g.moveTo(this.xOfMs(b.startMs, w), yOf(b.loud))));
      g.stroke();
    }
    // 알림 표시
    g.textAlign = 'center';
    let lastLabelX = -Infinity;
    for (const c of cues) {
      const x = this.xOfMs(this.msOfBar(c.bar), w);
      const sym = c.kind === 'climax' ? '★' : c.kind === 'rit' ? 'rit.' : c.kind === 'accel' ? 'accel.' : c.kind === 'fermata' ? '𝄐' : c.kind === 'cresc' ? '<' : c.kind === 'dim' ? '>' : '';
      if (!sym) continue;
      // 글자끼리 겹치면 건너뜀 (절정 ★은 늘 그림)
      if (c.kind !== 'climax' && x - lastLabelX < sym.length * 6 + 8) continue;
      if (c.kind !== 'climax') lastLabelX = x;
      g.fillStyle = c.kind === 'climax' ? '#facc15' : c.kind === 'rit' || c.kind === 'fermata' ? '#f0abfc' : '#cbd5e1';
      g.font = c.kind === 'climax' ? '700 14px system-ui, sans-serif' : 'italic 600 11px Georgia, serif';
      g.fillText(sym, x, top + 10);
    }
    // 마디 번호: 글자 간격이 40px 이상 되게 1 · 4 · 8 · 16 · 32 … 마디마다
    const span = this.xOfMs(this.msOfBar(bars.length), w) - this.xOfMs(this.msOfBar(0), w);
    const per = bars.length ? span / bars.length : 1;
    const step = [1, 2, 4, 8, 16, 32, 64, 128].find((s) => s * per >= 40) ?? 256;
    g.font = '600 11px system-ui, sans-serif';
    g.fillStyle = '#8b93a1';
    g.strokeStyle = '#262a33';
    g.lineWidth = 1;
    for (let i = 0; i < bars.length; i += step) {
      const x = this.xOfMs(bars[i].startMs, w);
      g.beginPath();
      g.moveTo(x, bottom);
      g.lineTo(x, bottom + 4);
      g.stroke();
      g.fillText(String(i + 1), x, h - 7);
    }
    // 시작 위치 · 지금 위치
    const xs = this.xOfMs(startMs, w);
    g.fillStyle = '#4ade80';
    g.beginPath();
    g.moveTo(xs - 6, bottom);
    g.lineTo(xs + 6, bottom);
    g.lineTo(xs, bottom - 9);
    g.closePath();
    g.fill();
    if (Number.isFinite(nowMs)) {
      const x = this.xOfMs(nowMs, w);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(this.xOfMs(0, w), top, x - this.xOfMs(0, w), bottom - top);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.textBaseline = 'alphabetic';
  }
}
