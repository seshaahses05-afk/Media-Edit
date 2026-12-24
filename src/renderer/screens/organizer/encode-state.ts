// The Export page's queue: each file's outputs (settings and output name), the user's own presets and
// the last settings used (this PC only), what each file is (size, frame rate, length, sound), and sending the
// outputs to the export queue.
import { cleanEncode, type EncodeSettings } from '../../../core/encode/settings.js';
import { formatDef, type FormatId, type HwEncoder } from '../../../core/encode/formats.js';
import { firstPreset, presetsFor } from '../../../core/encode/presets.js';
import type { EncodeSource } from '../../../core/encode/args.js';
import type { ExportRequest, FileEntry } from '../../../shared/types.js';
import { api } from '../../api.js';

/**
 * `dir`: the folder chosen for this output with Save As; none = the Save to folder or the original's.
 */
export interface Output { id: number; settings: EncodeSettings; name: string; dir?: string }
export interface SourceFacts extends EncodeSource { seconds: number; codec?: string }

const OWN_KEY = 'vo-encode-presets', LAST_KEY = 'vo-encode-last';
const outputs = new Map<string, Output[]>();
const facts = new Map<string, SourceFacts>();
let nextId = 1;
let hw: Promise<HwEncoder[]> | null = null;

const read = <T>(key: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* not remembered */ } };
export const baseName = (name: string) => name.replace(/\.[^.]+$/, '');

/** The user's own presets (all formats), each cleaned when read. */
export function ownPresets(format?: FormatId): EncodeSettings[] {
  return read<unknown[]>(OWN_KEY, []).map(cleanEncode).filter((p) => !format || p.format === format);
}

export function saveOwnPreset(s: EncodeSettings, name: string): EncodeSettings {
  const p = { ...s, preset: name };
  write(OWN_KEY, [...ownPresets().filter((x) => !(x.format === s.format && x.preset === name)), p]);
  return p;
}

export function deleteOwnPreset(format: FormatId, name: string): void {
  write(OWN_KEY, ownPresets().filter((x) => !(x.format === format && x.preset === name)));
}

export const isOwnPreset = (s: EncodeSettings) => ownPresets(s.format).some((p) => p.preset === s.preset);
export const presetMenu = (format: FormatId) => [...presetsFor(format), ...ownPresets(format)];

/** What a new output starts with: the last settings used for this kind of file, else a sensible preset. */
function startSettings(f: FileEntry): EncodeSettings {
  const sound = f.kind === 'audio';
  const last = read<unknown>(`${LAST_KEY}-${sound ? 'audio' : 'video'}`, null);
  return last ? cleanEncode(last) : firstPreset(sound ? 'aac' : 'h264');
}

export function rememberLast(s: EncodeSettings): void {
  write(`${LAST_KEY}-${formatDef(s.format).kind === 'audio' ? 'audio' : 'video'}`, s);
}

export function outputsOf(f: FileEntry): Output[] {
  let list = outputs.get(f.path);
  if (!list) { list = [{ id: nextId++, settings: startSettings(f), name: `${baseName(f.name)}_export` }]; outputs.set(f.path, list); }
  return list;
}

export function addOutput(f: FileEntry, from?: Output): void {
  const list = outputsOf(f);
  list.push({ id: nextId++, settings: from ? structuredClone(from.settings) : startSettings(f), name: `${baseName(f.name)}_export${list.length + 1}` });
}

/** A file's outputs put back as they were (Undo of a removal). */
export function putOutputs(path: string, list: Output[]): void {
  outputs.set(path, list);
}

export function removeOutput(f: FileEntry, id: number): void {
  outputs.set(f.path, outputsOf(f).filter((o) => o.id !== id));
}

export function setOutput(f: FileEntry, id: number, change: Partial<Output>): void {
  outputs.set(f.path, outputsOf(f).map((o) => (o.id === id ? { ...o, ...change } : o)));
  if (change.settings) rememberLast(change.settings);
}

/** What the file is (read once). */
export async function factsOf(f: FileEntry): Promise<SourceFacts> {
  const known = facts.get(f.path);
  if (known) return known;
  const p = await api.probeFull(f.path).catch(() => null);
  const r: SourceFacts = {
    width: p?.width ?? 0, height: p?.height ?? 0, fps: p?.fps ?? 0, seconds: p?.durationSec ?? 0,
    hasVideo: f.kind === 'video', hasAudio: p?.hasAudio ?? f.kind === 'audio', codec: p?.videoCodec ?? p?.audioCodec,
  };
  facts.set(f.path, r);
  return r;
}
export const knownFacts = (path: string) => facts.get(path);

/** The graphics-card encoders that work on this PC (asked once). */
export function hwEncoders(): Promise<HwEncoder[]> {
  return (hw ??= api.encodeHw().catch(() => []));
}

/** Every output of every file as export-queue jobs. */
export async function requestsFor(files: FileEntry[]): Promise<ExportRequest[]> {
  const out: ExportRequest[] = [];
  for (const f of files) {
    const fx = await factsOf(f);
    for (const o of outputsOf(f)) {
      out.push({
        source: f.path, kind: 'encode', name: o.name, segments: [{ start: 0, end: Math.max(0.1, fx.seconds) }], save: 'exact', format: 'same',
        fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, encode: structuredClone(o.settings), ...(o.dir ? { outDir: o.dir } : {}),
      });
    }
  }
  return out;
}
