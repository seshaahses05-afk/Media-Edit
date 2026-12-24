// Split into parts: a long video cut into equal parts for Reels — every `len`
// seconds from the start (or the In) to the end (or the Out), in order. Pure: the parts, their names and the
// "Part {part} of {total}" text. Used by the Split into parts window and its tests.

export type LastPart = 'keep' | 'join' | 'drop';
export interface SplitPart { n: number; start: number; end: number }

/** The lengths offered as buttons (seconds); any other length is Custom. */
export const SPLIT_LENGTHS = [15, 30, 40, 55, 60, 90] as const;
/** At most this many parts per video, so a slip (a 1 s length on a 3 h video) cannot flood the queue. */
export const MAX_PARTS = 500;
/** A last part shorter than this is never kept on its own (it would be a flash). */
const TINY = 0.5;

/**
 * The parts of `from`–`to` (seconds), each `len` long; the last one shorter unless it comes out even: kept as its own
 * part, joined to the one before, or left out. Numbered from 1.
 */
export function splitPlan(from: number, to: number, len: number, last: LastPart): SplitPart[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(len) || len < 1 || to - from < 0.1) return [];
  const out: SplitPart[] = [];
  for (let a = from; a < to - 1e-6 && out.length < MAX_PARTS; a += len) out.push({ n: out.length + 1, start: round(a), end: round(Math.min(to, a + len)) });
  const tail = out[out.length - 1];
  const short = out.length > 1 && tail.end - tail.start < len - 1e-6;
  if (short && (last === 'join' || tail.end - tail.start < TINY)) { out.pop(); out[out.length - 1].end = tail.end; }
  else if (short && last === 'drop') out.pop();
  return out;
}

const round = (s: number) => Math.round(s * 1000) / 1000;

/** Digits for part numbers: at least 2 ("Part 01"), so files sort in order (Part 10 after Part 09). */
export function partDigits(total: number): number {
  return Math.max(2, String(Math.max(1, total)).length);
}

/** The file name (without extension) of part `n`: "My video_Part_01" (the export queue turns spaces into _). */
export function partFileName(base: string, n: number, total: number): string {
  return `${base}_Part_${String(n).padStart(partDigits(total), '0')}`;
}

/** The bottom text of part `n`: `{part}` and `{total}` filled in ("Part {part} of {total}" → "Part 3 of 66"). */
export function partText(template: string, n: number, total: number): string {
  return template.replace(/\{part\}/gi, String(n)).replace(/\{total\}/gi, String(total));
}

/** "1:05", "1:00:00": a time for the part list. */
export function clockText(s: number): string {
  const t = Math.max(0, Math.round(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

/** "0:45", "45", "1:05" or "65" typed for Custom → seconds; null when it is not a length. */
export function parseLength(text: string): number | null {
  const t = text.trim();
  const m = /^(?:(\d{1,2}):)?(\d{1,4})$/.exec(t);
  if (!m) return null;
  const s = (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
  return s >= 1 && s <= 3600 ? s : null;
}
