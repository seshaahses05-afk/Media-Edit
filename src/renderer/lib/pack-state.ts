// The Playback pack as the windows see it: what plays here, and the message for a file that needs the pack.
import type { PackStatus } from '../../shared/playback-pack.js';
import { api } from '../api.js';
import { toast } from '../components/modal.js';

let status: PackStatus | null = null;
const listeners = new Set<() => void>();

export async function refreshPack(): Promise<PackStatus | null> {
  status = await api.packStatus().catch(() => null);
  for (const f of listeners) f();
  return status;
}
export function pack(): PackStatus | null { return status; }
export function setPack(s: PackStatus): void { status = s; for (const f of listeners) f(); }

const PACK_HINT = 'The sound of this file needs the Playback pack (Help › Playback Setup).';

/** Says it once per file for a while, so opening many files does not repeat it every time. */
const told = new Set<string>();
export async function tellIfPackNeeded(path: string): Promise<void> {
  if (told.has(path) || !status || status.state === 'full') return;
  if (await api.soundWay(path).catch(() => 'ok') === 'ok' || told.has(path)) return;
  told.add(path);
  toast(PACK_HINT, 6000);
}
