// 녹음 분석 일꾼 (Web Worker): 긴 곡(15분)의 특징 뽑기 · 박 찾기를 화면과 다른 스레드에서 한다
//   → 분석하는 동안에도 3D 무대 · 버튼이 멈추지 않는다
//   받는 것: { pcm: Float32Array (모노 FEAT_SR) }   보내는 것: { progress } … { features, analysis } 또는 { error }
import { FEAT_SR, analyzeRecording, extractFeatures } from './classical';

self.onmessage = async (ev: MessageEvent<{ pcm: Float32Array }>) => {
  try {
    const features = await extractFeatures(ev.data.pcm, FEAT_SR, (p) => self.postMessage({ progress: p }));
    const analysis = analyzeRecording(features);
    const f = features;
    (self as unknown as Worker).postMessage({ features, analysis }, [f.onset.buffer, f.low.buffer, f.rmsDb.buffer, f.chroma.buffer]);
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
