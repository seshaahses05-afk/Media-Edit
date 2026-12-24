// Output file names for the Video tool (VIDEO_TAB_SPEC §5, §7). Pure functions.

/** Splits "clip.final.MP4" into "clip.final" and ".MP4". */
export function splitExt(name: string): { base: string; ext: string } {
  const i = name.lastIndexOf('.');
  return i > 0 ? { base: name.slice(0, i), ext: name.slice(i) } : { base: name, ext: '' };
}

/** A name that is safe on Windows, macOS and Linux: no \ / : * ? " < > |, spaces become _. */
export function safeName(text: string): string {
  return text
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
}

/** `{file}_{number}_{name}` → "Podcast_Ep12_Full_01_Intro". `number` is two digits (three from 100 clips). */
export function patternName(pattern: string, v: { file: string; number: number; name: string; total?: number }): string {
  const digits = Math.max(2, String(v.total ?? v.number).length);
  const out = (pattern.trim() || '{file}_{number}_{name}')
    .replace(/\{file\}/g, v.file)
    .replace(/\{number\}/g, String(v.number).padStart(digits, '0'))
    .replace(/\{name\}/g, v.name);
  return safeName(out).replace(/_+/g, '_').replace(/^_|_$/g, '') || `${safeName(v.file)}_${String(v.number).padStart(digits, '0')}`;
}

/** "name.mp4", or "name_2.mp4", "name_3.mp4"… — the first one `taken` says is free. Never overwrites. */
export function uniqueName(base: string, ext: string, taken: (fileName: string) => boolean): string {
  if (!taken(base + ext)) return base + ext;
  for (let n = 2; ; n++) if (!taken(`${base}_${n}${ext}`)) return `${base}_${n}${ext}`;
}
