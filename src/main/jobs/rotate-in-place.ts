// Rotate and apply: writes a video's rotation flag into the original file — the one
// exception to "originals are never changed", and only these 36 bytes. Safeguards:
// - the file's whole layout is checked first (rotation-flag.ts); anything unusual is refused and nothing is written;
// - the old and new bytes are kept in a journal in the app's folder (written to disk) before the file is touched;
// - after writing, the bytes are read back, the layout checked again, the size compared and (with FFmpeg) the file
//   read by ffprobe: streams and length must be as before and the turn as asked; if anything differs, the old bytes
//   are put back;
// - the file's dates are kept as they were;
// - Undo writes the old bytes back, only when the file has not been changed since;
// - at start, a journal left half-done (power cut, crash) is finished or put back (repairRotations).
import { open, readFile, readdir, rename, unlink, utimes, mkdir, type FileHandle } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import type { ByteReader } from '../../core/media/mp4.js';
import { addTurn, findRotationFlag, FLAG_EXTS, MATRIX_BYTES, matrixFor } from '../../core/media/rotation-flag.js';

/** What ffprobe sees of a file (streams and length; `cw` its turn), or null when it cannot read it. */
export type ProbeLook = (path: string) => Promise<{ fp: string; cw: number } | null>;
export interface RotateResult { ok: boolean; cw?: number; error?: string }

interface Step { offset: number; old: string; new: string; size: number; atimeMs: number; mtimeMs: number; state: 'writing' | 'done' | 'undoing'; at: string }
interface Journal { path: string; steps: Step[] }

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const journalFile = (dir: string, path: string) => join(dir, `${createHash('sha1').update(path.toLowerCase()).digest('hex')}.json`);

function readerOf(fh: FileHandle, size: number): ByteReader {
  return {
    size,
    async read(offset, length) {
      const len = Math.max(0, Math.min(length, size - offset)), buf = Buffer.alloc(len);
      const { bytesRead } = await fh.read(buf, 0, len, offset);
      return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
    },
  };
}

async function loadJournal(dir: string, path: string): Promise<Journal> {
  try {
    const j = JSON.parse(await readFile(journalFile(dir, path), 'utf8')) as Journal;
    return Array.isArray(j.steps) ? j : { path, steps: [] };
  } catch { return { path, steps: [] }; }
}

/** Saves the journal so it survives a power cut: written in full, flushed to disk, then put in place. */
async function saveJournal(dir: string, j: Journal): Promise<void> {
  await mkdir(dir, { recursive: true });
  const file = journalFile(dir, j.path);
  if (!j.steps.length) { await unlink(file).catch(() => undefined); return; }
  const tmp = `${file}.tmp`, fh = await open(tmp, 'w');
  try { await fh.writeFile(JSON.stringify(j), 'utf8'); await fh.sync(); } finally { await fh.close(); }
  await rename(tmp, file);
}

async function openForWrite(path: string): Promise<FileHandle | string> {
  try { return await open(path, 'r+'); } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return 'The file is no longer there.';
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') return 'The file is open in another program or is read-only. Close it there and try again. Nothing was changed.';
    return `The file could not be opened (${code ?? 'unknown'}). Nothing was changed.`;
  }
}

/** Writes `bytes` at `offset`, flushes it to disk and reads it back. */
async function put(fh: FileHandle, offset: number, bytes: Uint8Array): Promise<boolean> {
  await fh.write(bytes, 0, bytes.length, offset);
  await fh.sync();
  const back = Buffer.alloc(bytes.length);
  await fh.read(back, 0, bytes.length, offset);
  return same(back, bytes);
}

/** Whether the file can be undone (its last change by the app is complete). */
export async function canUndoRotation(dir: string, path: string): Promise<boolean> {
  const j = await loadJournal(dir, path);
  return j.steps[j.steps.length - 1]?.state === 'done';
}

/** Turns the video by `deg` (±90, 180) by its rotation flag, in the original file. */
export async function rotateInPlace(dir: string, path: string, deg: number, look?: ProbeLook): Promise<RotateResult> {
  if (!FLAG_EXTS.has(extname(path).toLowerCase())) return { ok: false, error: 'Only MP4, MOV, M4V and 3GP files have a rotation flag. Nothing was changed.' };
  if (deg % 90 !== 0) return { ok: false, error: 'Only quarter turns can be applied.' };
  const fh = await openForWrite(path);
  if (typeof fh === 'string') return { ok: false, error: fh };
  let step: Step | null = null, j: Journal | null = null;
  try {
    const st = await fh.stat(), check = await findRotationFlag(readerOf(fh, st.size));
    if (!check.ok) return { ok: false, error: `${check.why} Nothing was changed.` };
    const { spot } = check, cw = addTurn(spot.cw, deg);
    if (cw === spot.cw) return { ok: true, cw };
    const before = look ? await look(path) : null;
    if (look && !before) return { ok: false, error: 'FFmpeg could not read the file, so it was left alone. Nothing was changed.' };
    const next = matrixFor(cw, spot.width, spot.height);
    j = await loadJournal(dir, path);
    step = { offset: spot.offset, old: hex(spot.bytes), new: hex(next), size: st.size, atimeMs: st.atimeMs, mtimeMs: st.mtimeMs, state: 'writing', at: new Date().toISOString() };
    j.steps.push(step);
    await saveJournal(dir, j);
    let good = await put(fh, spot.offset, next);
    const again = good ? await findRotationFlag(readerOf(fh, (await fh.stat()).size)) : null;
    good = good && !!again?.ok && again.spot.offset === spot.offset && again.spot.cw === cw && (await fh.stat()).size === st.size;
    await fh.close();
    await utimes(path, st.atimeMs / 1000, st.mtimeMs / 1000);
    if (good && look) {
      const after = await look(path);
      good = !!after && after.fp === before!.fp && after.cw === cw;
    }
    if (!good) {
      const back = await openForWrite(path);
      if (typeof back !== 'string') { try { await put(back, spot.offset, spot.bytes); } finally { await back.close(); } await utimes(path, st.atimeMs / 1000, st.mtimeMs / 1000); }
      j.steps.pop();
      await saveJournal(dir, j);
      return { ok: false, error: 'The file did not check out after the change, so the old flag was put back. Nothing was changed.' };
    }
    step.state = 'done';
    await saveJournal(dir, j);
    return { ok: true, cw };
  } finally {
    await fh.close().catch(() => undefined);
  }
}

/** Undo: the last applied turn is taken back, only if the file is exactly as the app left it. */
export async function undoRotation(dir: string, path: string): Promise<RotateResult> {
  const j = await loadJournal(dir, path), step = j.steps[j.steps.length - 1];
  if (!step || step.state !== 'done') return { ok: false, error: 'There is no applied turn to undo for this file.' };
  const fh = await openForWrite(path);
  if (typeof fh === 'string') return { ok: false, error: fh };
  try {
    const st = await fh.stat(), now = Buffer.alloc(MATRIX_BYTES);
    await fh.read(now, 0, MATRIX_BYTES, step.offset);
    const check = await findRotationFlag(readerOf(fh, st.size));
    if (st.size !== step.size || hex(now) !== step.new || !check.ok || check.spot.offset !== step.offset) {
      return { ok: false, error: 'The file was changed by another program since, so Undo was not done. Nothing was changed.' };
    }
    step.state = 'undoing';
    await saveJournal(dir, j);
    const old = Buffer.from(step.old, 'hex');
    if (!(await put(fh, step.offset, old))) {
      await put(fh, step.offset, Buffer.from(step.new, 'hex'));
      step.state = 'done';
      await saveJournal(dir, j);
      return { ok: false, error: 'Undo could not be checked, so the file was left as it was.' };
    }
    await fh.close();
    await utimes(path, step.atimeMs / 1000, step.mtimeMs / 1000);
    j.steps.pop();
    await saveJournal(dir, j);
    return { ok: true };
  } finally {
    await fh.close().catch(() => undefined);
  }
}

/**
 * Whether bytes read at a journal's place can be that change cut off half-way: every byte is either the old one or the
 * new one. Another file now at the same path (a card swapped) almost never passes this, so it is left alone.
 */
export function partOfStep(now: Buffer, oldHex: string, newHex: string): boolean {
  const o = Buffer.from(oldHex, 'hex'), n = Buffer.from(newHex, 'hex');
  if (now.length !== o.length || o.length !== n.length) return false;
  for (let i = 0; i < now.length; i++) if (now[i] !== o[i] && now[i] !== n[i]) return false;
  return true;
}

/**
 * At start: a change cut off half-way (power cut, crash) is finished or put back, so a file is never left with a
 * half-written flag. Returns the files it looked at. A file whose size differs from the journal's, or whose bytes
 * there are neither the old or new ones nor changed since the turn began, is not the same file (a card swapped):
 * it is not touched and the journal is kept for when the right file is back.
 */
export async function repairRotations(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[]), seen: string[] = [];
  for (const n of names.filter((x) => x.endsWith('.json'))) {
    let j: Journal;
    try { j = JSON.parse(await readFile(join(dir, n), 'utf8')) as Journal; } catch { continue; }
    const step = j.steps?.[j.steps.length - 1];
    if (!step || step.state === 'done') continue;
    const fh = await openForWrite(j.path);
    if (typeof fh === 'string') continue;
    let same = true;
    try {
      const now = Buffer.alloc(MATRIX_BYTES);
      await fh.read(now, 0, MATRIX_BYTES, step.offset);
      // The same file: its size is the journal's, and the bytes there are the old or new ones — or, torn some other
      // way, it was last changed after the turn began (a swapped card's video was not).
      const st = await fh.stat(), began = Date.parse(step.at);
      same = st.size === step.size && (partOfStep(now, step.old, step.new) || (Number.isFinite(began) && st.mtimeMs >= began - 5000));
      if (!same) { console.warn(`[rotate] not repaired: ${j.path} is not the file that was being turned`); continue; }
      const finished = hex(now) === (step.state === 'writing' ? step.new : step.old);
      if (finished && step.state === 'writing') step.state = 'done';
      else {
        if (hex(now) !== step.old) await put(fh, step.offset, Buffer.from(step.old, 'hex'));
        j.steps.pop();
      }
      seen.push(j.path);
    } finally { await fh.close(); }
    if (!same) continue;
    await utimes(j.path, step.atimeMs / 1000, step.mtimeMs / 1000).catch(() => undefined);
    await saveJournal(dir, j);
  }
  return seen;
}
