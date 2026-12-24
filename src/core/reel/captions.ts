// Reel edit Auto captions (AUTO_CAPTIONS.md): the lines FFmpeg's whisper filter
// writes (SRT) made into short caption texts on the reel's clock. Pure.
import { partLength, partStart, transDur, type ReelPart } from './reel.js';
import { newItemId, type ReelText } from './reel-items.js';
import { TEXT_PRESETS } from './text-styles.js';

export interface CaptionLine { start: number; end: number; text: string }

/** Letters per caption at most (short lines, like phone reels). */
export const CAPTION_MAX = 32;

/** Whisper's languages most likely needed here; "auto" lets it find the language itself. */
export const CAPTION_LANGS: Array<[string, string]> = [
  ['auto', 'Auto-detect'], ['en', 'English'], ['ta', 'Tamil'], ['hi', 'Hindi'], ['te', 'Telugu'], ['ml', 'Malayalam'], ['kn', 'Kannada'],
  ['bn', 'Bengali'], ['mr', 'Marathi'], ['gu', 'Gujarati'], ['pa', 'Punjabi'], ['ur', 'Urdu'], ['si', 'Sinhala'], ['ne', 'Nepali'],
  ['ar', 'Arabic'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ms', 'Malay'], ['id', 'Indonesian'], ['th', 'Thai'],
  ['vi', 'Vietnamese'], ['tl', 'Tagalog'], ['fr', 'French'], ['de', 'German'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['it', 'Italian'],
  ['nl', 'Dutch'], ['ru', 'Russian'], ['tr', 'Turkish'], ['pl', 'Polish'],
];

const time = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;

/** The lines of an SRT file; sound marks like [BLANK_AUDIO] or (music) are left out. */
export function parseSrt(srt: string): CaptionLine[] {
  const out: CaptionLine[] = [];
  for (const block of srt.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => l.includes('-->'));
    const m = i >= 0 ? /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[i]) : null;
    if (!m) continue;
    const text = lines.slice(i + 1).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || /^[[(].*[\])]$/.test(text)) continue;
    out.push({ start: time(m[1], m[2], m[3], m[4]), end: time(m[5], m[6], m[7], m[8]), text });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** A line longer than `max` letters split at spaces; its time shared by the letters. */
export function splitLine(l: CaptionLine, max = CAPTION_MAX): CaptionLine[] {
  const pieces: string[] = [];
  for (const w of l.text.split(' ')) {
    const last = pieces.length - 1;
    if (last >= 0 && (pieces[last] + ' ' + w).length <= max) pieces[last] += ' ' + w;
    else pieces.push(w);
  }
  const total = pieces.reduce((n, p) => n + p.length, 0) || 1;
  let at = l.start;
  return pieces.map((text) => {
    const end = at + ((l.end - l.start) * text.length) / total;
    const piece = { start: at, end, text };
    at = end;
    return piece;
  });
}

/**
 * Tidy lines: long ones split, a very short one ("day.") joined to the line before when they fit and follow
 * closely, and no line running into the next.
 */
export function tidyLines(lines: readonly CaptionLine[], max = CAPTION_MAX): CaptionLine[] {
  const out: CaptionLine[] = [];
  for (const l of lines.flatMap((x) => splitLine(x, max))) {
    const prev = out[out.length - 1];
    if (prev && l.text.length < 8 && l.start - prev.end < 0.3 && prev.text.length + 1 + l.text.length <= max + 8) {
      out[out.length - 1] = { ...prev, end: Math.max(prev.end, l.end), text: `${prev.text} ${l.text}` };
    } else out.push({ ...l });
  }
  for (let i = 0; i < out.length - 1; i++) out[i].end = Math.min(out[i].end, out[i + 1].start);
  return out.filter((l) => l.end - l.start >= 0.1);
}

/**
 * Lines heard in each part (times from the part's start in its own file) put on the reel's clock: the part's
 * place in the reel plus the time divided by its speed, only what the part really shows.
 */
export function linesOnReel(parts: readonly ReelPart[], perPart: ReadonlyArray<readonly CaptionLine[] | null>): CaptionLine[] {
  const all: CaptionLine[] = [];
  parts.forEach((p, i) => {
    const at = partStart(parts, i), shown = partLength(p) - (i < parts.length - 1 ? transDur(parts, i) : 0);
    for (const l of perPart[i] ?? []) {
      const start = Math.max(0, l.start / p.speed), end = Math.min(shown, l.end / p.speed);
      if (end - start >= 0.1) all.push({ start: at + start, end: at + end, text: l.text });
    }
  });
  return tidyLines(all.sort((a, b) => a.start - b.start));
}

/** The caption texts: the Subtitle box style near the bottom (a long line shrinks to fit when drawn). */
export function captionTexts(lines: readonly CaptionLine[], font: string): ReelText[] {
  const p = TEXT_PRESETS.find((x) => x.id === 'subtitle');
  return lines.map((l) => ({
    id: newItemId(), text: l.text, font: p?.font ?? font, bold: p?.bold ?? true, size: 5, color: p?.color ?? '#FFFFFF', style: p?.style ?? 'box',
    fx: { ...(p?.fx ?? {}) }, ...(p ? { preset: p.id } : {}), x: 50, y: 82, start: l.start, length: l.end - l.start, caption: true, row: 0,
  }));
}

/** The look of a caption that all captions share: everything but the words, time and place. */
export const CAPTION_LOOK: ReadonlyArray<keyof ReelText> = ['font', 'bold', 'size', 'color', 'style', 'fx', 'preset', 'animIn', 'animOut'];
