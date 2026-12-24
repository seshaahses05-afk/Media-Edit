// Auto sync by the sound waves off the window's thread: each other camera against the first.
import { matchWaves, type WaveResult } from './wave-match.js';

export interface WaveJob { rate: number; ref: Float32Array; others: Array<{ id: string; data: Float32Array }> }
export interface WaveJobResult { results: Array<{ id: string; result: WaveResult }> }

const ctx = self as unknown as { onmessage: ((e: MessageEvent<WaveJob>) => void) | null; postMessage(msg: WaveJobResult): void };

ctx.onmessage = (e) => {
  const { rate, ref, others } = e.data;
  ctx.postMessage({ results: others.map((o) => ({ id: o.id, result: matchWaves(ref, o.data, rate) })) });
};
