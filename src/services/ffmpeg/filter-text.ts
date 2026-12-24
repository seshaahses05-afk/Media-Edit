// Small pieces of FFmpeg filter text shared by the Video tool's command lines (edit.ts, overlay-graph.ts).

/** A number for a filter: at most 6 decimals, no exponent. */
export const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** Fade in / out filters for a part of `len` seconds (picture, or sound with `audio`). */
export function fadeFilters(len: number, fadeIn: number, fadeOut: number, audio: boolean): string[] {
  const f = audio ? 'afade' : 'fade';
  const out: string[] = [];
  if (fadeIn > 0) out.push(`${f}=t=in:st=0:d=${num(Math.min(fadeIn, len))}`);
  if (fadeOut > 0) out.push(`${f}=t=out:st=${num(Math.max(0, len - fadeOut))}:d=${num(Math.min(fadeOut, len))}`);
  return out;
}

/**
 * A step whose command line is too long for Windows (32 767 letters; a reel with many captions) reads its filter
 * graph from a file instead (`-/filter_complex`, FFmpeg 7 and later). Returns the step and the file to write.
 */
export function graphInFile<T extends { args: string[] }>(step: T, path: string): { step: T; files: Array<{ path: string; content: string }> } {
  const i = step.args.indexOf('-filter_complex');
  if (i < 0 || step.args.reduce((n, a) => n + a.length + 3, 0) < 30000) return { step, files: [] };
  const args = [...step.args];
  args.splice(i, 2, '-/filter_complex', path);
  return { step: { ...step, args }, files: [{ path, content: step.args[i + 1] }] };
}

/**
 * A sound made stereo at 48 kHz for mixing. A one-channel (mono) sound is put on both sides at full level: FFmpeg's
 * own conversion would make it 3 dB quieter than the file. `mono`: the export queue found it so.
 */
export const stereoFrom = (mono: boolean) => `aresample=48000,${mono ? 'pan=stereo|c0=c0|c1=c0,' : ''}aformat=sample_fmts=fltp:channel_layouts=stereo`;

/** Whether the export queue found `path`'s sound to be one channel. */
export const isMono = (req: { mono?: string[] }, path: string) => !!req.mono?.includes(path);
