// 내 클래식 녹음 재생기: 녹음 파일을 지휘에 맞춰 빠르게 · 느리게 · 세게 · 여리게 · 멈춤
//
// [한눈에 보기]
//   <audio>(원본 파일) ─▶ MediaElementSource ─▶ 셈여림 볼륨 ─▶ 멈춤 볼륨(페이드) ─▶ 스피커
//   빠르기 = playbackRate (0.7 ~ 1.4배). preservesPitch = 음 높이는 그대로, 빠르기만 바뀐다
//
//   실전(live): 지휘 템포 따라가기 — follower.ts(TempoFollower)와 같은 규칙을 "녹음 위의 박"에 적용한다
//     ① 준비 박 두 번 → 간격 = 템포. 세 번째 박이 올 시각에 녹음이 시작 위치에서 재생된다
//     ② 박이 오면 "지금 녹음이 있는 박 위치(b)"에서 가장 가까운 박 k를 찾고, 다음 박 k+1에 지휘 템포로 닿도록 배속을 정한다
//        녹음 자체의 템포가 바뀌는 곳(느려짐 · 늘임표)도 박 위치로 계산하니 자연스럽게 따라간다
//     ③ 박 간격의 2.2배 동안 박이 없으면 소리를 줄이며 멈춰 기다린다. 다시 박이 오면 그 자리에서 이어서
//   연습(fixed): 원래 템포(또는 85% · 70%)로 그냥 재생. 사용자는 박에 맞춰 따라 지휘하고 화면이 판정한다
//
// [설명] 시계: 지휘 박 시각은 AudioContext.currentTime(초). <audio>의 currentTime은 띄엄띄엄 바뀌므로
//   "기준점(녹음 위치, 그때 오디오 시각) + 지난 시간 × 배속"으로 녹음 위치를 계산하고, 실제 값과 80ms 넘게 벌어질 때만 다시 맞춘다.
import { beatOfMs, msOfBeat } from './classical';
import type { Clock, FollowState } from './follower';

const RATE_MIN = 0.7;
const RATE_MAX = 1.4;
const MIN_SPB = 60 / 200;
const MAX_SPB = 60 / 40;
const TEMPO_FOLLOW = 0.5;
const HOLD_AFTER = 2.2;
const TICK_MS = 25;
const LOOKAHEAD_S = 0.12;

export interface IctusLog {
  /** 오디오 시각 (초) */
  t: number;
  /** 가장 가까운 녹음 박 */
  k: number;
  /** 지휘 박 - 녹음 박 (ms). + 늦음, - 빠름 */
  errMs: number;
  /** 지휘 박 간격으로 본 내 템포 (첫 박은 NaN) */
  myBpm: number;
}

export class RecPlayer implements Clock {
  state: FollowState = 'waiting';
  /** 지금 들리는 1박 길이 (실제 초) */
  spb = 0.6;
  /** 'live' = 지휘를 따라감, 'fixed' = 정해진 배속으로 그냥 재생 */
  mode: 'live' | 'fixed' = 'live';
  readonly audio: HTMLAudioElement;
  private dyn: GainNode;
  private fade: GainNode;
  private music: GainNode;
  private beats: number[] = [];
  private url = '';
  private timer = 0;
  /** 녹음 위치 기준점: 녹음 초 / 그때 오디오 시각 / 배속 */
  private mAnchor = 0;
  private cAnchor = 0;
  private rate = 1;
  private running = false;
  /** 실전: 이 오디오 시각이 되면 재생 시작 (준비 박 다음 박) */
  private startAt = Infinity;
  private prep: number[] = [];
  private lastIctus = -Infinity;
  private conductorSpb = 0.6;
  private nextClick = 0;
  private lastBeatInt = -Infinity;
  private pauseTimer = 0;
  /** 시작 박 (타임라인에서 고른 마디) */
  startBeat = 0;
  /** 연습 배속 */
  speed = 1;
  /** 박마다 딸깍 (1박 = 높게) */
  metronome = false;
  /** 박 번호 → 마디 첫 박인지 (딸깍 강세) */
  isDownbeat: (k: number) => boolean = () => false;
  /** 박을 지날 때마다 (오케스트라 그림 · 통계) */
  onBeat: (k: number, when: number) => void = () => {};
  readonly log: IctusLog[] = [];
  /** 박 번호 → 그 박을 지난 오디오 시각 */
  readonly crossed = new Map<number, number>();

  constructor(readonly ctx: AudioContext) {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.preservesPitch = true;
    const src = ctx.createMediaElementSource(this.audio);
    this.music = ctx.createGain();
    this.dyn = ctx.createGain();
    this.fade = ctx.createGain();
    src.connect(this.music).connect(this.dyn).connect(this.fade).connect(ctx.destination);
    this.audio.addEventListener('ended', () => {
      if (this.state === 'playing' || this.state === 'holding') this.finish();
    });
  }

  /** 녹음 · 박 목록 바꾸기 (처음 상태로) */
  async load(blob: Blob, beats: number[]): Promise<void> {
    this.stop();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(blob);
    this.audio.src = this.url;
    this.beats = beats;
    this.reset();
    await new Promise<void>((resolve) => {
      if (this.audio.readyState >= 1) return resolve();
      const ok = () => resolve();
      this.audio.addEventListener('loadedmetadata', ok, { once: true });
      this.audio.addEventListener('error', ok, { once: true });
      setTimeout(ok, 4000); // 메타데이터가 늦어도 화면은 멈추지 않게 (재생할 때 다시 맞춘다)
    });
  }

  setBeats(beats: number[]): void {
    this.beats = beats;
  }

  get lengthBeats(): number {
    return Math.max(1, this.beats.length - 1);
  }

  /** 처음 상태: 멈추고 시작 위치로 */
  reset(): void {
    this.stop();
    this.state = 'waiting';
    this.prep = [];
    this.lastIctus = -Infinity;
    this.startAt = Infinity;
    this.log.length = 0;
    this.crossed.clear();
    this.lastBeatInt = -Infinity;
    this.rate = 1;
    this.audio.playbackRate = 1;
    this.mAnchor = this.mediaOfBeat(this.startBeat);
    this.cAnchor = this.ctx.currentTime;
    this.spb = this.localSpb(this.startBeat);
    this.conductorSpb = this.spb;
    if (this.beats.length && Number.isFinite(this.mAnchor)) {
      try {
        this.audio.currentTime = Math.max(0, this.mAnchor);
      } catch {
        // 아직 메타데이터 없음 — 재생할 때 다시 맞춘다
      }
    }
    this.fade.gain.cancelScheduledValues(this.ctx.currentTime);
    this.fade.gain.value = 1;
    this.dyn.gain.value = 1;
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.pauseTimer);
    this.timer = 0;
    this.running = false;
    this.audio.pause();
  }

  /** 녹음 위치(초) ↔ 박 */
  beatOfMedia(sec: number): number {
    return beatOfMs(this.beats, sec * 1000);
  }
  mediaOfBeat(b: number): number {
    return msOfBeat(this.beats, b) / 1000;
  }
  /** 박 b 근처의 원래 1박 길이 (녹음 초) */
  localSpb(b: number): number {
    if (this.beats.length < 2) return 0.6;
    const k = Math.max(0, Math.min(this.beats.length - 2, Math.floor(b)));
    return (this.beats[k + 1] - this.beats[k]) / 1000;
  }

  /** 오디오 시각 t에 들리는 녹음 위치 (초) */
  mediaAt(t: number): number {
    return this.running ? this.mAnchor + (t - this.cAnchor) * this.rate : this.mAnchor;
  }

  // Clock ---------------------------------------------------------------
  beatAt(t: number): number {
    if (this.state === 'waiting') return -Infinity;
    return Math.min(this.beatOfMedia(this.mediaAt(t)), this.lengthBeats);
  }

  timeOf(beat: number): number {
    if (!this.running || this.rate <= 0) return Infinity;
    return this.cAnchor + (this.mediaOfBeat(beat) - this.mAnchor) / this.rate;
  }

  tick(now: number): void {
    // 실전: 준비 박 다음 박 시각이 되면 재생 시작
    if (this.state === 'playing' && !this.running && now >= this.startAt - 0.02) this.play(now, this.mediaOfBeat(this.startBeat));
    if (!this.running) return;
    // <audio> 실제 위치와 계산 위치가 벌어지면 다시 맞춘다
    const actual = this.audio.currentTime;
    if (Math.abs(actual - this.mediaAt(now)) > 0.08) {
      this.mAnchor = actual;
      this.cAnchor = now;
    }
    const b = this.beatOfMedia(this.mediaAt(now));
    this.spb = this.localSpb(b) / this.rate;
    // 박을 지날 때
    const bi = Math.floor(b);
    if (bi > this.lastBeatInt) {
      for (let k = Math.max(bi, this.lastBeatInt + 1); k <= bi; k++) {
        const when = Math.min(now, this.timeOf(k));
        this.crossed.set(k, when);
        this.onBeat(k, when);
      }
      this.lastBeatInt = bi;
    }
    // 딸깍
    if (this.metronome) {
      const until = this.beatOfMedia(this.mediaAt(now + LOOKAHEAD_S));
      if (this.nextClick < b - 0.5) this.nextClick = Math.ceil(b);
      while (this.nextClick <= until && this.nextClick <= this.lengthBeats) {
        const k = this.nextClick++;
        const when = this.timeOf(k);
        if (when >= now - 0.01) this.click(when, this.isDownbeat(k));
      }
    }
    if (this.mode === 'live' && this.state === 'playing' && now - this.lastIctus > HOLD_AFTER * this.conductorSpb) this.hold(now);
    if (b >= this.lengthBeats + 0.5 || this.audio.ended) this.finish();
  }

  // 실전 ----------------------------------------------------------------
  get prepCount(): number {
    return this.prep.length;
  }

  /** 지휘 박. t = 오디오 시각 */
  onIctus(t: number): IctusLog | null {
    if (this.mode !== 'live' || this.state === 'done') return null;
    const now = this.ctx.currentTime;
    if (this.state === 'waiting') {
      this.prep.push(t);
      if (this.prep.length > 2) this.prep.shift();
      if (this.prep.length < 2) return null;
      const gap = this.prep[1] - this.prep[0];
      if (gap < MIN_SPB || gap > MAX_SPB) {
        this.prep = [t];
        return null;
      }
      this.conductorSpb = gap;
      this.rate = clampRate(this.localSpb(this.startBeat) / gap);
      this.startAt = t + gap;
      this.state = 'playing';
      this.lastIctus = t;
      this.startTimer();
      return null;
    }
    if (this.state === 'holding') {
      // 기다리던 자리에서 이어서
      this.state = 'playing';
      this.lastIctus = t;
      this.play(now, this.mAnchor);
      return null;
    }
    if (!this.running) {
      // 준비 박 직후 시작 전에 온 박 = 1박째
      this.lastIctus = t;
      return null;
    }
    const b = this.beatAt(t);
    const gap = t - this.lastIctus;
    const myBpm = gap >= MIN_SPB * 0.8 && gap <= MAX_SPB ? 60 / gap : NaN;
    if (Number.isFinite(myBpm)) this.conductorSpb = Math.min(MAX_SPB, Math.max(MIN_SPB, this.conductorSpb + TEMPO_FOLLOW * (gap - this.conductorSpb)));
    const k = Math.max(Math.ceil(this.startBeat), Math.round(b));
    const errMs = (t - this.timeOf(k)) * 1000;
    // 다음 박(k+1)에 지휘 템포로 닿도록 배속
    const pos = this.mediaAt(now);
    const remainS = this.conductorSpb - (now - t);
    const need = this.mediaOfBeat(k + 1) - pos;
    const rate = clampRate(need / Math.max(0.15, remainS));
    this.setRate(now, rate);
    this.lastIctus = t;
    const entry = { t, k, errMs, myBpm };
    this.log.push(entry);
    return entry;
  }

  // 연습 ----------------------------------------------------------------
  /** 정해진 배속으로 재생. 시작 박 한 마디 앞(beatsBefore)부터 들려준다 */
  startFixed(now: number, beatsBefore: number): void {
    this.reset();
    this.mode = 'fixed';
    this.state = 'playing';
    this.rate = this.speed;
    const from = Math.max(0, this.mediaOfBeat(this.startBeat - beatsBefore));
    this.startTimer();
    this.play(now, from);
  }

  /** 셈여림 0~1 → 볼륨 0.6 ~ 1.25배 (녹음 자체의 셈여림이 있으니 살짝만) */
  setDynamics(level: number): void {
    const g = this.mode === 'live' ? 0.6 + 0.65 * Math.max(0, Math.min(1, level)) : 1;
    this.dyn.gain.setTargetAtTime(g, this.ctx.currentTime, 0.25);
  }

  /** 음악 소리 끄기 (딸깍만 듣는 박 연습) */
  setMusic(on: boolean): void {
    this.music.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05);
  }

  // 내부 ----------------------------------------------------------------
  private startTimer(): void {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.tick(this.ctx.currentTime), TICK_MS);
  }

  private play(now: number, fromSec: number): void {
    clearTimeout(this.pauseTimer);
    try {
      if (Math.abs(this.audio.currentTime - fromSec) > 0.03) this.audio.currentTime = fromSec;
    } catch {
      // 무시
    }
    this.audio.playbackRate = this.rate;
    this.mAnchor = fromSec;
    this.cAnchor = now;
    this.running = true;
    this.nextClick = Math.ceil(this.beatOfMedia(fromSec));
    this.lastBeatInt = Math.floor(this.beatOfMedia(fromSec)) - 1;
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(1, now + 0.08);
    this.audio.play().catch((err) => console.warn('녹음 재생 실패', err));
  }

  private setRate(now: number, rate: number): void {
    this.mAnchor = this.mediaAt(now);
    this.cAnchor = now;
    this.rate = rate;
    this.audio.playbackRate = rate;
  }

  /** 지휘가 멈춤 → 0.3초에 걸쳐 소리를 줄이고 멈춘다 */
  private hold(now: number): void {
    this.state = 'holding';
    this.mAnchor = this.mediaAt(now);
    this.cAnchor = now;
    this.running = false;
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.3);
    clearTimeout(this.pauseTimer);
    this.pauseTimer = window.setTimeout(() => {
      if (this.state === 'holding') {
        this.audio.pause();
        try {
          this.audio.currentTime = this.mAnchor;
        } catch {
          // 무시
        }
      }
    }, 320);
  }

  /** 끝내기 (곡 끝 · 성적표 보기) */
  end(): void {
    if (this.state === 'playing' || this.state === 'holding') this.finish();
  }

  private finish(): void {
    this.state = 'done';
    this.mAnchor = this.mediaAt(this.ctx.currentTime);
    this.running = false;
    clearInterval(this.timer);
    const now = this.ctx.currentTime;
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 1.5);
    this.pauseTimer = window.setTimeout(() => this.audio.pause(), 1600);
  }

  private click(when: number, accent: boolean): void {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1175;
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(accent ? 0.45 : 0.25, when + 0.002);
    env.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
    osc.connect(env).connect(this.ctx.destination);
    osc.start(when);
    osc.stop(when + 0.07);
  }

  /** 지금 배속 (화면 · 시험용) */
  get playbackRate(): number {
    return this.rate;
  }
}

const clampRate = (r: number) => Math.min(RATE_MAX, Math.max(RATE_MIN, r));
