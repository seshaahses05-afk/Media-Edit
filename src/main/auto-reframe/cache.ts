// Auto Reframe: the people found in a video are saved once per video in the app's own data folder, so
// reopening it, or changing the output size, the two-people choice or Smoothness, never analyses again.
// The result is used again only while the video file is unchanged (same size and date).
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PersonSample } from '../../core/reframe/auto-person/path.js';

export const MODEL_ID = 'person_detection_mediapipe_2023mar';
/** How the frames were looked at (whole and in squares). An analysis made another way is done again when asked. */
export const METHOD = 'whole+squares';

export interface PersonAnalysis { model: string; method?: string; fps: number; size: number; modified: number; samples: PersonSample[] }

const dir = () => join(app.getPath('userData'), 'auto-reframe');
const fileFor = (path: string) => join(dir(), createHash('sha1').update(process.platform === 'win32' ? path.toLowerCase() : path).digest('hex') + '.json');

export function loadAnalysis(path: string, size: number, modified: number): PersonAnalysis | null {
  try {
    const a = JSON.parse(readFileSync(fileFor(path), 'utf8')) as PersonAnalysis;
    return a.model === MODEL_ID && a.method === METHOD && a.size === size && Math.abs(a.modified - modified) < 1 && Array.isArray(a.samples) ? a : null;
  } catch {
    return null;
  }
}

export function saveAnalysis(path: string, a: PersonAnalysis): void {
  mkdirSync(dir(), { recursive: true });
  // Boxes rounded to 4 places: plenty for framing, and the file stays small.
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  // The face too: without it, a reopened video zoomed past 100 % had no height to frame by.
  const samples = a.samples.map((s) => ({ t: r(s.t), people: s.people.map((p) => ({ x: r(p.x), y: r(p.y), w: r(p.w), h: r(p.h), fx: r(p.fx), fy: r(p.fy), score: r(p.score) })) }));
  writeFileSync(fileFor(path), JSON.stringify({ ...a, path, samples }));
}
