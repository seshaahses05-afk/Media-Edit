// Builds the sharp frequency view off the window's main thread (see detail.ts).
import { buildDetail, type DetailJob, type SpecDetail } from './detail.js';

self.onmessage = (e: MessageEvent<DetailJob>) => {
  const out: SpecDetail = buildDetail(e.data);
  (self as unknown as Worker).postMessage(out, out.lanes.map((l) => l.buffer));
};
