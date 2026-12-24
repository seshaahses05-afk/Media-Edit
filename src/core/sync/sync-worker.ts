// Runs audio auto-sync off the UI thread so the app stays responsive.
import { findOffset, type SyncResult } from './correlate.js';

export interface SyncJob {
  rate: number;
  reference: Float32Array;
  others: Array<{ id: string; envelope: Float32Array }>;
}

export interface SyncJobResult {
  results: Array<{ id: string } & SyncResult>;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<SyncJob>) => void) | null;
  postMessage(msg: SyncJobResult): void;
};

ctx.onmessage = (e) => {
  const { rate, reference, others } = e.data;
  const results = others.map((o) => ({ id: o.id, ...findOffset(reference, o.envelope, rate) }));
  ctx.postMessage({ results });
};
