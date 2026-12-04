// 곡 끝 성적표 (내 클래식 파일): 구간별 박 맞춤 · 내 템포 vs 원래 템포 그래프 · 셈여림 맞춤 · 다음에 해 볼 것
//
// [한눈에 보기]
//   박 맞춤   : 구간 안에서 지나간 녹음 박 중, 내 박이 ±150ms 안에 들어온 비율
//   템포 그래프: 마디마다 원래 녹음 템포(회색) vs 내 지휘 박 간격으로 본 템포(파랑)
//   셈여림    : 마디마다 "내 박 크기"와 "녹음 세기"가 같이 오르내렸나 (상관계수 -1 ~ 1)
import type { Layout, RecAnalysis } from './classical';
import { SECTION_COLOR } from './timeline';

export interface RecIctus {
  k: number;
  errMs: number;
  /** 그 박의 셈여림 0~1 (박 크기) */
  level: number;
  /** 박 간격으로 본 내 템포 (첫 박은 NaN) */
  myBpm: number;
}

export interface RecReport {
  html: string;
  /** 그래프 그리기 (보고서가 화면에 붙은 뒤) */
  draw(canvas: HTMLCanvasElement): void;
  /** 시험 · 기록용 숫자 */
  summary: { accuracy: number; meanErrMs: number; dynCorr: number; tempoRatio: number; sections: { label: string; acc: number }[] };
}

const GOOD_MS = 150;

export function buildReport(a: RecAnalysis, L: Layout, ictus: RecIctus[], crossed: Map<number, number>, mode: 'live' | 'fixed', speed: number): RecReport {
  const nBeats = a.beats.length;
  const barOfBeat = (k: number) => Math.max(0, Math.floor((k - a.phase) / a.meter));
  const passed = new Set([...crossed.keys()]);
  const byK = new Map<number, RecIctus>();
  for (const e of ictus) if (!byK.has(e.k) || Math.abs(e.errMs) < Math.abs(byK.get(e.k)!.errMs)) byK.set(e.k, e);

  // 구간별
  const secRows = L.sections.map((s) => {
    const b0 = L.bars[s.bar0]?.beat ?? nBeats;
    const b1 = L.bars[s.bar1]?.beat ?? nBeats;
    let expected = 0;
    let good = 0;
    const errs: number[] = [];
    const levels: number[] = [];
    for (let k = b0; k < b1; k++) {
      if (!passed.has(k)) continue;
      expected++;
      const e = byK.get(k);
      if (!e) continue;
      errs.push(e.errMs);
      levels.push(e.level);
      if (Math.abs(e.errMs) <= GOOD_MS) good++;
    }
    return { s, expected, good, acc: expected ? good / expected : NaN, meanErr: mean(errs), level: mean(levels) };
  });
  const played = secRows.filter((r) => r.expected > 0);
  const totalExp = played.reduce((x, r) => x + r.expected, 0);
  const totalGood = played.reduce((x, r) => x + r.good, 0);
  const accuracy = totalExp ? totalGood / totalExp : 0;
  const allErr = [...byK.values()].filter((e) => Math.abs(e.errMs) <= 400).map((e) => e.errMs);
  const meanErr = mean(allErr);

  // 마디별 템포 · 세기
  const barMine = new Map<number, { bpm: number[]; level: number[] }>();
  for (const e of ictus) {
    const b = barOfBeat(e.k);
    const row = barMine.get(b) ?? { bpm: [], level: [] };
    if (Number.isFinite(e.myBpm)) row.bpm.push(e.myBpm);
    row.level.push(e.level);
    barMine.set(b, row);
  }
  const barsPlayed = [...barMine.keys()].sort((x, y) => x - y);
  const pairs = barsPlayed.filter((b) => L.bars[b]).map((b) => ({ my: mean(barMine.get(b)!.level), rec: L.bars[b].loud }));
  const dynCorr = pairs.length >= 6 ? corr(pairs.map((p) => p.my), pairs.map((p) => p.rec)) : NaN;
  const tempoPairs = barsPlayed
    .filter((b) => L.bars[b] && barMine.get(b)!.bpm.length)
    .map((b) => ({ b, my: median(barMine.get(b)!.bpm), orig: L.bars[b].bpm * (mode === 'fixed' ? speed : 1) }));
  const tempoRatio = tempoPairs.length ? median(tempoPairs.map((p) => p.my / p.orig)) : NaN;

  // 다음에 해 볼 것
  const tips: string[] = [];
  if (Math.abs(meanErr) > 40 && allErr.length >= 8)
    tips.push(meanErr > 0 ? `박을 평균 ${Math.round(meanErr)}ms <b>늦게</b> 찍어요. 음악을 기다리지 말고 박 조금 앞에서 내려오기 시작하세요` : `박을 평균 ${Math.round(-meanErr)}ms <b>서둘러</b> 찍어요. 바닥에서 한 번 숨 쉬듯 기다려 보세요`);
  const worst = played.filter((r) => r.expected >= 6).sort((x, y) => x.acc - y.acc)[0];
  if (worst && worst.acc < 0.7) tips.push(`<b>${worst.s.label}</b> 구간 박 맞춤이 가장 낮았어요 (${pct(worst.acc)}). 타임라인에서 그 마디를 눌러 그 부분만 연습해 보세요`);
  if (Number.isFinite(dynCorr) && dynCorr < 0.3) {
    const q = played.filter((r) => r.s.kind === 'quiet' && Number.isFinite(r.level));
    const l = played.filter((r) => r.s.kind === 'loud' && Number.isFinite(r.level));
    const ql = mean(q.map((r) => r.level));
    const ll = mean(l.map((r) => r.level));
    tips.push(
      q.length && l.length && ql >= ll - 0.05
        ? '여린 구간(파랑)과 센 구간(주황)을 비슷한 크기로 지휘했어요. <b>p는 손목만 작게, f는 팔 전체로 크게</b>'
        : '음악이 커지고 작아지는 곳에 맞춰 박 크기를 바꿔 보세요 (타임라인의 세기 곡선을 미리 보세요)',
    );
  }
  const rits = L.cues.filter((c) => c.kind === 'rit' && barMine.has(c.bar));
  for (const c of rits.slice(0, 1)) {
    const before = median(barsPlayed.filter((b) => b < c.bar && b >= c.bar - 4).flatMap((b) => barMine.get(b)!.bpm));
    const at = median([c.bar, c.bar + 1, c.bar + 2].filter((b) => barMine.has(b)).flatMap((b) => barMine.get(b)!.bpm));
    if (Number.isFinite(before) && Number.isFinite(at) && at > before * 0.93) tips.push(`${c.bar + 1}마디는 녹음이 <b>느려지는 곳(rit.)</b>인데 템포를 그대로 유지했어요. 박 사이를 조금씩 넓혀 보세요`);
  }
  if (mode === 'live' && Number.isFinite(tempoRatio) && Math.abs(tempoRatio - 1) > 0.15)
    tips.push(`원래 연주보다 평균 ${Math.round(Math.abs(tempoRatio - 1) * 100)}% ${tempoRatio > 1 ? '빠르게' : '느리게'} 지휘했어요${tempoRatio > 1.35 || tempoRatio < 0.72 ? ' (녹음은 0.7 ~ 1.4배까지만 따라갑니다)' : ''}`);
  if (!tips.length) tips.push(accuracy >= 0.8 ? '아주 좋아요! 실전 지휘에서 템포를 바꿔 가며 나만의 해석을 해 보세요' : '박마다 공을 바닥에 튀기듯 — 내려오는 속도는 빠르게, 올라가는 건 천천히');

  const rest = secRows.length - played.length;
  const rows = played
    .map((r) => {
      const acc = Number.isFinite(r.acc) ? pct(r.acc) : '—';
      const bar = Number.isFinite(r.acc) ? `<i style="width:${Math.round(r.acc * 100)}%;background:${SECTION_COLOR[r.s.kind]}"></i>` : '';
      return `<tr><td><span class="dot" style="background:${SECTION_COLOR[r.s.kind]}"></span>${r.s.label}</td><td>${r.s.bar0 + 1}–${r.s.bar1}</td><td class="accbar">${bar}<span>${acc}</span></td><td>${r.expected ? `${r.good}/${r.expected}` : ''}</td></tr>`;
    })
    .join('') + (rest ? `<tr><td colspan="4" style="color:#8b93a1">아직 지휘하지 않은 구간 ${rest}개 — 곡 지도를 눌러 그 마디부터 연습할 수 있어요</td></tr>` : '');
  const dynText = Number.isFinite(dynCorr) ? `${dynCorr >= 0.5 ? '잘 맞음' : dynCorr >= 0.2 ? '조금 맞음' : '거의 안 맞음'} (${dynCorr.toFixed(2)})` : '—';
  const html = `<div class="rep">
    <h2>지휘 성적표 · ${mode === 'live' ? '실전 지휘' : `따라하기 (${Math.round(speed * 100)}%)`}</h2>
    <div class="rep-nums">
      <div><small>박 맞춤</small><b>${pct(accuracy)}</b><small>${totalGood} / ${totalExp}박</small></div>
      <div><small>평균 어긋남</small><b>${allErr.length ? `${meanErr > 0 ? '+' : ''}${Math.round(meanErr)}ms` : '—'}</b><small>${allErr.length ? (meanErr > 0 ? '늦음' : '빠름') : ''}</small></div>
      <div><small>셈여림 맞춤</small><b>${Number.isFinite(dynCorr) ? Math.round(Math.max(0, dynCorr) * 100) + '점' : '—'}</b><small>${dynText}</small></div>
      <div><small>원래 템포 대비</small><b>${Number.isFinite(tempoRatio) ? Math.round(tempoRatio * 100) + '%' : '—'}</b><small>${a.meter}박자</small></div>
    </div>
    <h3>템포 — 원래 녹음(회색) vs 내 지휘(파랑)</h3>
    <canvas id="rep-graph"></canvas>
    <h3>구간별 박 맞춤</h3>
    <table><thead><tr><th>구간</th><th>마디</th><th>박 맞춤</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <h3>다음에 해 볼 것</h3>
    <ul>${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
  </div>`;

  const draw = (canvas: HTMLCanvasElement) => {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 160;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0b0d12';
    g.fillRect(0, 0, w, h);
    const first = barsPlayed[0] ?? 0;
    const last = Math.max(first + 1, barsPlayed[barsPlayed.length - 1] ?? 1);
    const orig = L.bars.slice(first, last + 1).map((b, i) => ({ b: first + i, v: b.bpm * (mode === 'fixed' ? speed : 1) }));
    const vals = [...orig.map((o) => o.v), ...tempoPairs.map((p) => p.my)].filter(Number.isFinite);
    const lo = Math.max(20, Math.min(...vals, 200) * 0.9);
    const hi = Math.min(260, Math.max(...vals, 40) * 1.1);
    const pad = { l: 34, r: 8, t: 8, b: 18 };
    const X = (b: number) => pad.l + ((b - first) / (last - first)) * (w - pad.l - pad.r);
    const Y = (v: number) => h - pad.b - ((v - lo) / Math.max(1, hi - lo)) * (h - pad.t - pad.b);
    // 구간 배경
    for (const s of L.sections) {
      if (s.bar1 < first || s.bar0 > last) continue;
      g.fillStyle = SECTION_COLOR[s.kind];
      g.globalAlpha = 0.12;
      g.fillRect(X(Math.max(first, s.bar0)), pad.t, X(Math.min(last, s.bar1)) - X(Math.max(first, s.bar0)), h - pad.t - pad.b);
    }
    g.globalAlpha = 1;
    // 눈금
    g.fillStyle = '#8b93a1';
    g.font = '11px system-ui, sans-serif';
    g.textAlign = 'right';
    for (const v of niceTicks(lo, hi)) {
      g.fillText(String(v), pad.l - 4, Y(v) + 4);
      g.strokeStyle = '#1c2029';
      g.beginPath();
      g.moveTo(pad.l, Y(v));
      g.lineTo(w - pad.r, Y(v));
      g.stroke();
    }
    g.textAlign = 'center';
    g.fillText(`${first + 1}마디`, X(first) + 14, h - 4);
    g.fillText(`${last + 1}`, X(last) - 6, h - 4);
    // 원래 (회색)
    g.strokeStyle = '#9ca3af';
    g.lineWidth = 2;
    g.beginPath();
    orig.forEach((o, i) => (i ? g.lineTo(X(o.b), Y(o.v)) : g.moveTo(X(o.b), Y(o.v))));
    g.stroke();
    // 내 지휘 (파랑)
    g.strokeStyle = '#60a5fa';
    g.fillStyle = '#60a5fa';
    g.lineWidth = 2;
    g.beginPath();
    tempoPairs.forEach((p, i) => (i ? g.lineTo(X(p.b), Y(p.my)) : g.moveTo(X(p.b), Y(p.my))));
    g.stroke();
    for (const p of tempoPairs) {
      g.beginPath();
      g.arc(X(p.b), Y(p.my), 2.5, 0, Math.PI * 2);
      g.fill();
    }
  };

  return {
    html,
    draw,
    summary: { accuracy, meanErrMs: meanErr, dynCorr, tempoRatio, sections: played.map((r) => ({ label: r.s.label, acc: r.acc })) },
  };
}

function niceTicks(lo: number, hi: number): number[] {
  const step = [5, 10, 20, 40].find((s) => (hi - lo) / s <= 5) ?? 50;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN;
}
function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}
function corr(x: number[], y: number[]): number {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}
