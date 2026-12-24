// Save turned copy (replacing 's): the turn set in
// Cut's Rotation is saved as a new, turned copy in a "Turned copies" folder next to the video, made as Turn
// copies makes it (main/ipc/turn-copies.ts: copied, then the copy's rotation flag set, or repacked by FFmpeg; never
// re-encoded). The original is only read, never written: "never damage the original file". Undo on file stays only for
// videos turned in place by older versions, to put them back as they were.
import { api } from '../api.js';
import { confirmDialog, toast } from '../components/modal.js';

export const turnName = (deg: number): string => {
  const d = ((deg % 360) + 360) % 360;
  return d === 90 ? '90° right' : d === 270 ? '90° left' : d === 180 ? '180°' : 'upright';
};

/** Asks, then saves a turned copy next to the video. The copy's path, or null (a refusal or failure is shown). */
export async function saveTurnedCopy(path: string, name: string, deg: number): Promise<string | null> {
  const cw = (((deg % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  if (!cw) { toast('Turn the picture first.', 3000); return null; }
  const turn = turnName(cw);
  const yes = await confirmDialog('Save a turned copy?',
    `A copy of ${name}, turned ${turn}, is saved in a “Turned copies” folder.`, 'Save copy');
  if (!yes) return null;
  toast('Saving the turned copy…', 2000);
  const r = await api.turnCopiesStart([{ path, cw }]).catch((e: Error) => ({ made: [] as string[], failed: [], cancelled: false, folders: [], error: e.message }));
  const made = r.made[0];
  if (!made) { toast(r.error ?? r.failed[0]?.why ?? 'The turned copy could not be made.', 6000); return null; }
  const file = made.split(/[\\/]/).pop() ?? made;
  toast(`Saved “Turned copies\\${file}”, turned ${turn}.`, 5000);
  return made;
}

/** Takes back a turn written into the file by an older version (it puts the original back as it was). */
export async function undoTurnOnFile(path: string, name: string): Promise<boolean> {
  const r = await api.fileRotateUndo(path);
  if (!r.ok) { toast(r.error ?? 'Undo could not be done.', 6000); return false; }
  toast(`${name}: the rotation is back as it was.`);
  return true;
}
