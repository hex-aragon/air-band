// 오리지널 곡 반주 신시사이저 (베이스 · 화음 · 멜로디). 파일 없이 오디오 엔진의 발진기(oscillator)로 소리를 만든다.
//
// [설명] 소리 하나 = 발진기(파형) → 저역 통과 필터(밝기) → 음량 봉투(빠르게 켜졌다가 줄어듦) → 출력
//   모든 소리는 "몇 초에 시작"을 미리 예약한다(main.ts scheduleAudio가 200ms 앞까지). 그래서 화면이 버벅여도 박자는 정확하다.

import type { LeadTone, PadTone } from './originals';

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);

export class BackingSynth {
  private bus: GainNode;
  private echo: DelayNode;
  constructor(private ctx: AudioContext, dest: AudioNode) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.5; // 내가 치는 드럼이 묻히지 않게
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.bus.connect(comp).connect(dest);
    // 멜로디 메아리 (박자에 맞춘 딜레이)
    this.echo = ctx.createDelay(2);
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    this.echo.connect(fb).connect(this.echo);
    this.echo.connect(wet).connect(this.bus);
  }

  setTempo(beatMs: number): void {
    this.echo.delayTime.value = Math.min(1.9, (beatMs * 0.75) / 1000);
  }

  /** 소리 하나 */
  private voice(o: {
    type: OscillatorType;
    freq: number;
    when: number;
    dur: number;
    peak: number;
    cutoff: number;
    cutoffEnd?: number;
    attack?: number;
    release?: number;
    detune?: number;
    q?: number;
    echo?: boolean;
  }): void {
    const { ctx } = this;
    const attack = o.attack ?? 0.005;
    const release = o.release ?? 0.08;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.value = o.freq;
    if (o.detune) osc.detune.value = o.detune;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.cutoff, o.when);
    if (o.cutoffEnd !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(60, o.cutoffEnd), o.when + Math.max(0.05, o.dur));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, o.when);
    g.gain.linearRampToValueAtTime(o.peak, o.when + attack);
    g.gain.setTargetAtTime(o.peak * 0.7, o.when + attack, Math.max(0.02, o.dur * 0.5));
    const end = o.when + Math.max(o.dur, attack + 0.01);
    g.gain.setTargetAtTime(0, end, release / 3);
    osc.connect(f).connect(g).connect(this.bus);
    if (o.echo) g.connect(this.echo);
    osc.start(o.when);
    osc.stop(end + release * 2 + 0.05);
  }

  bass(midi: number, when: number, durMs: number, vel: number): void {
    const dur = durMs / 1000;
    const v = (vel / 127) * 0.42;
    this.voice({ type: 'sawtooth', freq: mtof(midi), when, dur, peak: v, cutoff: 900, cutoffEnd: 260, q: 2, release: 0.06 });
    this.voice({ type: 'sine', freq: mtof(midi - 12), when, dur, peak: v * 0.9, cutoff: 400, release: 0.06 });
  }

  pad(midis: number[], when: number, durMs: number, tone: PadTone): void {
    const dur = durMs / 1000;
    for (const m of midis) {
      const freq = mtof(m);
      if (tone === 'ep') {
        // 전자 피아노: 부드러운 사인 + 위 배음, 빨리 줄어듦
        this.voice({ type: 'sine', freq, when, dur: Math.min(dur, 1.6), peak: 0.09, cutoff: 3000, release: 0.4 });
        this.voice({ type: 'triangle', freq: freq * 2, when, dur: 0.25, peak: 0.03, cutoff: 4000, release: 0.2 });
      } else if (tone === 'organ') {
        this.voice({ type: 'sine', freq, when, dur, peak: 0.06, cutoff: 2000, attack: 0.15, release: 0.5 });
        this.voice({ type: 'sine', freq: freq * 2, when, dur, peak: 0.03, cutoff: 3000, attack: 0.15, release: 0.5 });
        this.voice({ type: 'triangle', freq: freq / 2, when, dur, peak: 0.03, cutoff: 1200, attack: 0.2, release: 0.5 });
      } else if (tone === 'square') {
        // EDM 펌핑 신스: 박마다 다시 쳐서 출렁이는 느낌
        const beat = dur / 4;
        for (let k = 0; k < 4; k++) this.voice({ type: 'square', freq, when: when + k * beat, dur: beat * 0.7, peak: 0.035, cutoff: 2400, cutoffEnd: 700, attack: 0.03, release: 0.05 });
      } else {
        this.voice({ type: 'sawtooth', freq, when, dur, peak: 0.035, cutoff: 1600, attack: 0.12, release: 0.4, detune: -9 });
        this.voice({ type: 'sawtooth', freq, when, dur, peak: 0.035, cutoff: 1600, attack: 0.12, release: 0.4, detune: 9 });
      }
    }
  }

  lead(midi: number, when: number, durMs: number, vel: number, tone: LeadTone): void {
    const dur = durMs / 1000;
    const v = (vel / 127) * 0.16;
    const freq = mtof(midi);
    if (tone === 'pluck') this.voice({ type: 'square', freq, when, dur: Math.min(dur, 0.3), peak: v, cutoff: 4000, cutoffEnd: 500, release: 0.1, echo: true });
    else if (tone === 'bell') {
      this.voice({ type: 'sine', freq, when, dur: Math.min(dur, 0.8), peak: v * 1.3, cutoff: 6000, release: 0.4, echo: true });
      this.voice({ type: 'sine', freq: freq * 3, when, dur: 0.15, peak: v * 0.3, cutoff: 8000, release: 0.1 });
    } else if (tone === 'square') this.voice({ type: 'square', freq, when, dur, peak: v * 0.8, cutoff: 2600, release: 0.06, echo: true });
    else {
      this.voice({ type: 'sawtooth', freq, when, dur, peak: v * 0.7, cutoff: 3200, cutoffEnd: 1800, release: 0.08, detune: -6, echo: true });
      this.voice({ type: 'sawtooth', freq, when, dur, peak: v * 0.7, cutoff: 3200, cutoffEnd: 1800, release: 0.08, detune: 6 });
    }
  }
}
