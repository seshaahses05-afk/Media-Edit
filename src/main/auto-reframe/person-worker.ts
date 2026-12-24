// Auto Reframe: runs the person detector in a background thread, so the app never waits on it. Loaded only
// when Auto · follow person is used. The runtime is ONNX Runtime Web (MIT) on the processor, one thread.
// Each frame is looked at whole and in overlapping squares (faces about twice as big), and the people joined.
import { readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { DETECT_SIZE, decode, toInput, toSource, type PersonBox } from '../../core/reframe/auto-person/detect.js';
import { cropShrink, joinFound, regionToFrame, tilesFor } from '../../core/reframe/auto-person/tiles.js';

/** The few parts of ONNX Runtime used here. */
interface Ort {
  env: { wasm: { numThreads: number; wasmPaths: string } };
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(model: Uint8Array): Promise<{ run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>> }> };
}

export interface FrameJob { id: number; w: number; h: number; rgb: Uint8Array }
export interface FrameResult { id: number; people?: PersonBox[]; error?: string }

const { ortDir, modelPath } = workerData as { ortDir: string; modelPath: string };

const ready = (async () => {
  const ort = (await import(pathToFileURL(join(ortDir, 'ort.wasm.min.mjs')).href)) as Ort;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = pathToFileURL(ortDir + sep).href;
  const session = await ort.InferenceSession.create(readFileSync(modelPath));
  return { ort, session };
})();

parentPort?.on('message', async (job: FrameJob) => {
  try {
    const { ort, session } = await ready;
    const found: PersonBox[] = [];
    for (const r of tilesFor(job.w, job.h)) {
      const small = cropShrink(job.rgb, job.w, r, DETECT_SIZE);
      const input = new ort.Tensor('float32', toInput(small.rgb, small.w, small.h), [1, 3, DETECT_SIZE, DETECT_SIZE]);
      const out = await session.run({ 'input_1:0': input });
      for (const b of decode(out['Identity_1:0'].data, out['Identity:0'].data)) found.push(regionToFrame(toSource(b, small.w, small.h), r, job.w, job.h));
    }
    parentPort?.postMessage({ id: job.id, people: joinFound(found) } satisfies FrameResult);
  } catch (e) {
    parentPort?.postMessage({ id: job.id, error: (e as Error).message } satisfies FrameResult);
  }
});
