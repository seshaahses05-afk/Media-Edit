// Removing from the Export queue: a whole file's rows or any rows in between. It
// asks first for a whole file, several rows, or a row not finished yet; one Done or Ready row goes at once. Rows go
// from the list only — exported files are never touched. A row still encoding is stopped (its half-made file goes, as
// Stop does). Ctrl+Z puts them back (rows not finished wait again, from the start); Ctrl+Y removes them again.
import type { ExportItem, FileEntry } from '../../../shared/types.js';
import { api } from '../../api.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { outputsOf, putOutputs, removeOutput, type Output } from './encode-state.js';

export interface RemoveCtx {
  files: FileEntry[];
  jobs: ExportItem[];
  add(files: FileEntry[]): void;
  remove(path: string): void;
  redraw(): void;
}

interface Step { keys: string[]; token: number; outputs: Array<{ f: FileEntry; list: Output[]; whole: boolean }> }
const undoStack: Step[] = [];
const redoStack: string[][] = [];

/** The rows the keys stand for: "f:<path>" every row of that file, "j:<id>" a job, "o:<id>" an output not started. */
function expand(keys: readonly string[], ctx: RemoveCtx): { jobs: ExportItem[]; outs: Array<{ f: FileEntry; o: Output }> } {
  const jobs = new Map<number, ExportItem>(), outs = new Map<number, { f: FileEntry; o: Output }>();
  for (const k of keys) {
    if (k.startsWith('f:')) {
      const src = k.slice(2);
      for (const j of ctx.jobs) if (j.source === src) jobs.set(j.id, j);
      const f = ctx.files.find((x) => x.path === src);
      if (f) for (const o of outputsOf(f)) outs.set(o.id, { f, o });
    } else if (k.startsWith('j:')) {
      const j = ctx.jobs.find((x) => x.id === Number(k.slice(2)));
      if (j) jobs.set(j.id, j);
    } else if (k.startsWith('o:')) {
      for (const f of ctx.files) for (const o of outputsOf(f)) if (o.id === Number(k.slice(2))) outs.set(o.id, { f, o });
    }
  }
  return { jobs: [...jobs.values()], outs: [...outs.values()] };
}

/** Removes these rows; `ask` false for Redo. True when something was removed. */
export async function removeRows(keys: string[], ctx: RemoveCtx, ask = true): Promise<boolean> {
  const { jobs, outs } = expand(keys, ctx);
  const n = jobs.length + outs.length;
  if (!n) return false;
  const busy = jobs.filter((j) => j.status === 'running' || j.status === 'waiting');
  const running = busy.some((j) => j.status === 'running');
  const whole = keys.find((k) => k.startsWith('f:'));
  if (ask && (whole || n > 1 || busy.length)) {
    const title = whole && keys.length === 1 ? `Remove all ${n} row${n === 1 ? '' : 's'} of ${whole.slice(2).split(/[\\/]/).pop()}?` : `Remove ${n} row${n === 1 ? '' : 's'}?`;
    const note = busy.length ? `${busy.length} not finished yet will not be made${running ? ' (the one encoding now stops)' : ''}.` : 'Exported files stay in their folders.';
    if (!(await confirmDialog(title, note, 'Remove'))) return false;
  }
  // Outputs not started: kept as they were for Undo.
  const byFile = new Map<string, { f: FileEntry; ids: Set<number> }>();
  for (const { f, o } of outs) (byFile.get(f.path) ?? byFile.set(f.path, { f, ids: new Set() }).get(f.path)!).ids.add(o.id);
  const saved: Step['outputs'] = [];
  for (const { f, ids } of byFile.values()) {
    const list = outputsOf(f), all = list.every((o) => ids.has(o.id));
    saved.push({ f, list: [...list], whole: all });
    if (all) ctx.remove(f.path); else for (const id of ids) removeOutput(f, id);
  }
  const token = jobs.length ? await api.exportRemoveMany(jobs.map((j) => j.id)) : 0;
  undoStack.push({ keys, token, outputs: saved });
  if (undoStack.length > 50) undoStack.shift();
  redoStack.length = 0;
  ctx.redraw();
  if (!ask || !(whole || n > 1 || busy.length)) toast('Removed from the queue.', 1800);
  return true;
}

export async function undoRemove(ctx: RemoveCtx): Promise<boolean> {
  const s = undoStack.pop();
  if (!s) return false;
  if (s.token) await api.exportRestore(s.token);
  for (const { f, list, whole } of s.outputs) {
    putOutputs(f.path, list);
    if (whole) ctx.add([f]);
  }
  redoStack.push(s.keys);
  ctx.redraw();
  return true;
}

export async function redoRemove(ctx: RemoveCtx): Promise<boolean> {
  const keys = redoStack.pop();
  if (!keys) return false;
  const rest = [...redoStack];
  const done = await removeRows(keys, ctx, false);
  redoStack.splice(0, redoStack.length, ...rest);
  return done;
}
