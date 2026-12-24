// Saved thumbnails: which of Windows' own thumbnails to use, which saved ones to
// drop when the folder is full, and their names. Pure; tested.

/** At most this much disk for saved thumbnails (about 10 000 videos at ~20 KB). */
export const THUMB_LIMIT = 200 * 1024 * 1024;

/** The saved thumbnail's file name: from the file's path, size and date, so a changed file gets a new one. */
export function thumbKey(path: string, size: number, modified: number, hash: (s: string) => string): string {
  return hash(`${path.toLowerCase()}|${size}|${Math.round(modified)}`).slice(0, 32);
}

/**
 * Is Windows' thumbnail no good to show — mostly black or very dark (a fade-in, a lens cap), or an icon (see-through
 * corners)? `bgra`: its pixels, 4 bytes each (blue, green, red, alpha).
 */
export function unusableThumb(bgra: Uint8Array): boolean {
  const n = Math.floor(bgra.length / 4);
  if (!n) return true;
  let sum = 0, black = 0, clear = 0;
  const step = Math.max(1, Math.floor(n / 4000));
  let seen = 0;
  for (let i = 0; i < n; i += step) {
    const b = bgra[i * 4], g = bgra[i * 4 + 1], r = bgra[i * 4 + 2], a = bgra[i * 4 + 3];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += y;
    if (y < 20) black++;
    if (a < 200) clear++;
    seen++;
  }
  return clear / seen > 0.05 || sum / seen < 28 || black / seen > 0.85;
}

export interface SavedThumb { file: string; bytes: number; used: number }

/** The saved thumbnails to delete so the rest fit in `limit`: the least recently shown first. */
export function thumbsToDrop(list: readonly SavedThumb[], limit = THUMB_LIMIT): SavedThumb[] {
  let total = list.reduce((s, t) => s + t.bytes, 0);
  const out: SavedThumb[] = [];
  for (const t of [...list].sort((a, b) => a.used - b.used)) {
    if (total <= limit) break;
    out.push(t);
    total -= t.bytes;
  }
  return out;
}
