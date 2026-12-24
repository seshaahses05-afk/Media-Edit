// Thunglish caption: captions made from single words heard by Whisper's Large model, which writes Tamil in Tamil
// letters and
// English in English letters. Words are grouped 1–4 at a time, never across a pause or a sentence's end; an English
// word with a Tamil ending is joined with a hyphen ("reply-க்கு"); every caption keeps its words' own times, so the
// grouping can be changed later and captions joined or split. Separate from Auto captions, which is unchanged.
// Pure; tested.
import { partLength, partStart, transDur, type ReelPart } from './reel.js';
import { newItemId, type ReelText } from './reel-items.js';
import { CAPTION_LOOK } from './captions.js';
import { TEXT_PRESETS } from './text-styles.js';
import { reelSpans, sourceAt } from './source-map.js';

/** One word heard: from … to (s) and the word as Whisper wrote it. */
export interface CapWord { s: number; e: number; w: string }

/** The style Thunglish captions start with: like the sample it was made from, dark words on a teal box. */
export const THUNGLISH_PRESET = 'teal';
/** Most letters in one caption (a longer group takes fewer words). */
export const GROUP_LETTERS = 26;
/** A pause this long (s) always starts a new caption. */
export const GROUP_PAUSE = 0.35;

const TAMIL = /[஀-௿]/;
const LATIN = /[A-Za-z]/;
/** Tamil endings said straight after an English word ("own ஆ" → "own-ஆ", "reply க்கு" → "reply-க்கு"). */
const ENDINGS = new Set(['ஆ', 'ஓ', 'ஐ', 'அ', 'ஏ', 'ல', 'லே', 'ல்ல', 'க்கு', 'ஓட', 'லயே', 'லேயே', 'யா', 'யோ', 'ஸ்', 'னு']);

/** A word as shown: no punctuation at its ends; an English word running into a Tamil ending gets a hyphen. */
export function showWord(w: string): string {
  const t = w.trim().replace(/^[\s"“”'‘’(.,!?;:]+|[\s"“”'‘’).,!?;:]+$/g, '');
  return t.replace(/([A-Za-z0-9])([஀-௿])/g, '$1-$2');
}

/** Whether a word ends a sentence (the next one starts a new caption). */
const endsSentence = (w: string) => /[.?!]["”’)]*$/.test(w.trim());

/**
 * Words as heard: punctuation-only pieces dropped, and a short Tamil ending said straight after an English word joined
 * to it. Times stay each word's own.
 */
export function cleanWords(words: readonly CapWord[]): CapWord[] {
  const out: CapWord[] = [];
  for (const raw of words) {
    const w = raw.w.trim();
    if (!w || !/[\p{L}\p{N}]/u.test(w)) { if (out.length && endsSentence(w)) out[out.length - 1] = { ...out[out.length - 1], w: out[out.length - 1].w + w }; continue; }
    const prev = out[out.length - 1], bare = w.replace(/[.,!?;:]+$/, '');
    if (prev && ENDINGS.has(bare) && LATIN.test(prev.w) && !TAMIL.test(prev.w) && !endsSentence(prev.w) && raw.s - prev.e < 0.25) {
      out[out.length - 1] = { s: prev.s, e: Math.max(prev.e, raw.e), w: `${prev.w.replace(/[.,!?;:]+$/, '')}${w}` };
      continue;
    }
    out.push({ s: raw.s, e: Math.max(raw.s + 0.05, raw.e), w });
  }
  return out;
}

/**
 * Captions of up to `n` words (1–4): a new caption at a pause, after a sentence's end, or when the letters would pass
 * GROUP_LETTERS. Each caption lasts until the next one starts (or its last word ends, after a pause).
 */
export function groupWords(words: readonly CapWord[], n: number): Array<{ start: number; end: number; words: CapWord[] }> {
  const size = Math.max(1, Math.min(4, Math.round(n)));
  const groups: CapWord[][] = [];
  for (const w of words) {
    const g = groups[groups.length - 1], last = g?.[g.length - 1];
    const letters = g ? g.map((x) => showWord(x.w)).join(' ').length + 1 + showWord(w.w).length : 0;
    if (!g || g.length >= size || w.s - last!.e > GROUP_PAUSE || endsSentence(last!.w) || letters > GROUP_LETTERS) groups.push([w]);
    else g.push(w);
  }
  return groups.map((g, i) => {
    const next = groups[i + 1]?.[0].s, end = g[g.length - 1].e;
    return { start: g[0].s, end: next !== undefined && next - end <= GROUP_PAUSE ? next : end, words: g };
  });
}

/** Words heard in each part (times from the part's start in its own file) put on the reel's clock, only what it shows. */
export function wordsOnReel(parts: readonly ReelPart[], perPart: ReadonlyArray<readonly CapWord[] | null>): CapWord[] {
  const all: CapWord[] = [];
  parts.forEach((p, i) => {
    const at = partStart(parts, i), shown = partLength(p) - (i < parts.length - 1 ? transDur(parts, i) : 0);
    for (const w of perPart[i] ?? []) {
      const s = Math.max(0, w.s / p.speed), e = Math.min(shown, w.e / p.speed);
      if (e - s >= 0.02) all.push({ s: at + s, e: at + e, w: w.w });
    }
  });
  return all.sort((a, b) => a.s - b.s);
}

/** The caption texts for these groups: the teal style, a little below the middle, each with its words kept. */
export function thunglishTexts(groups: ReturnType<typeof groupWords>, font: string, look: Partial<ReelText> = {}): ReelText[] {
  const p = TEXT_PRESETS.find((x) => x.id === THUNGLISH_PRESET);
  return groups.filter((g) => g.end - g.start >= 0.05).map((g) => ({
    id: newItemId(), text: g.words.map((w) => showWord(w.w)).filter(Boolean).join(' '), font: p?.font ?? font, bold: p?.bold ?? true, size: 6,
    color: p?.color ?? '#0B1F24', style: p?.style ?? 'box', fx: { ...(p?.fx ?? {}) }, ...(p ? { preset: p.id } : {}),
    x: 50, y: 66, start: g.start, length: g.end - g.start, caption: true, capWords: g.words.map((w) => ({ ...w })), ...look,
  }));
}

/** The look all captions share, from one caption (with its place). */
function lookOf(t: ReelText | undefined): Partial<ReelText> {
  return t ? { ...Object.fromEntries(CAPTION_LOOK.map((k) => [k, t[k]])), x: t.x, y: t.y } as Partial<ReelText> : {};
}

/**
 * The texts with new Thunglish captions: the old captions go; when they were Thunglish captions their look and place
 * stay, else the teal style. Other texts are kept.
 */
export function withThunglish(texts: readonly ReelText[], parts: readonly ReelPart[], perJob: ReadonlyArray<readonly CapWord[]>, index: readonly number[], font: string, n: number): { texts: ReelText[]; added: ReelText[] } {
  const perPart = parts.map((_p, i) => (index.includes(i) ? cleanWords(perJob[index.indexOf(i)] ?? []) : null));
  const old = texts.find((t) => t.caption && t.capWords), others = texts.filter((t) => !t.caption);
  const added = thunglishTexts(groupWords(wordsOnReel(parts, perPart), n), font, lookOf(old));
  return { texts: [...others, ...added], added };
}

/** All the words of the captions that keep them, in order (an edited caption's words are already updated). */
const allWords = (texts: readonly ReelText[]) => texts.filter((t) => t.caption && t.capWords?.length).sort((a, b) => a.start - b.start).flatMap((t) => t.capWords!);

/** The captions grouped again, `n` words at a time; their look and place kept. Captions without words stay as they are. */
export function regroup(texts: readonly ReelText[], n: number, font: string): ReelText[] {
  const withWords = texts.filter((t) => t.caption && t.capWords?.length);
  if (!withWords.length) return [...texts];
  const look = lookOf(withWords.sort((a, b) => a.start - b.start)[0]);
  return [...texts.filter((t) => !(t.caption && t.capWords?.length)), ...thunglishTexts(groupWords(allWords(texts), n), font, look)];
}

/** Whether a reel has Thunglish captions (they are the video's, shown and saved in Cut too). */
export const hasThunglish = (r: { texts: readonly ReelText[] } | null | undefined): boolean => !!r?.texts.some((t) => t.caption && t.capWords?.length);

/**
 * The Thunglish captions of one reel (the video's) put on another's clock (a Cut part's): each caption where its stretch
 * of the video is seen there, each word at its own place. Captions not seen there are left out.
 */
export function mapCaptions(texts: readonly ReelText[], fromParts: readonly ReelPart[], toParts: readonly ReelPart[]): ReelText[] {
  const at = (t: number) => { const s = sourceAt(fromParts, t); return s ? reelSpans(toParts, s.t, s.t + 1e-4)[0] : undefined; };
  const out: ReelText[] = [];
  for (const t of texts) {
    if (!t.caption || !t.capWords?.length) continue;
    const a = at(t.start + 1e-4), b = at(Math.max(t.start, t.start + t.length - 1e-3));
    if (!a && !b) continue;
    const start = a ? a.at : 0, end = b ? b.at + 1e-3 : start + t.length;
    if (end - start < 0.03) continue;
    const words = t.capWords.flatMap((w) => { const ws = at(w.s + 1e-4), we = at(Math.max(w.s, w.e - 1e-3)); return ws ? [{ s: ws.at, e: we ? we.at + 1e-3 : ws.at + (w.e - w.s), w: w.w }] : []; });
    out.push({ ...t, id: newItemId(), start, length: end - start, capWords: words.length ? words : t.capWords.map((w) => ({ ...w })) });
  }
  return out;
}

/** How many words a caption has (0: not a Thunglish caption). */
export const wordCount = (t: ReelText) => t.capWords?.length ?? 0;

/** Caption `id` and the next one made one: their words together, from the first's start to the second's end. */
export function joinNext(texts: readonly ReelText[], id: number): ReelText[] {
  const caps = texts.filter((t) => t.caption).sort((a, b) => a.start - b.start), i = caps.findIndex((t) => t.id === id), a = caps[i], b = caps[i + 1];
  if (!a || !b || !a.capWords || !b.capWords) return [...texts];
  const words = [...a.capWords, ...b.capWords];
  const joined: ReelText = { ...a, text: `${a.text} ${b.text}`.trim(), capWords: words, length: Math.max(a.length, b.start + b.length - a.start) };
  return texts.filter((t) => t.id !== b.id).map((t) => (t.id === a.id ? joined : t));
}

/** Caption `id` made two: its first `k` words, then the rest from where the (k+1)th word starts. */
export function splitAt(texts: readonly ReelText[], id: number, k: number): ReelText[] {
  const t = texts.find((x) => x.id === id), words = t?.capWords;
  if (!t || !words || k < 1 || k >= words.length) return [...texts];
  const at = Math.max(t.start + 0.05, Math.min(t.start + t.length - 0.05, words[k].s));
  const shown = t.text.split(' '), first = words.slice(0, k), second = words.slice(k);
  // The shown words follow the heard ones when they match one to one; else the letters are shared out.
  const cut = shown.length === words.length ? k : Math.max(1, Math.min(shown.length - 1, Math.round((shown.length * k) / words.length)));
  const a: ReelText = { ...t, text: shown.slice(0, cut).join(' '), capWords: first, length: at - t.start };
  const b: ReelText = { ...t, id: newItemId(), text: shown.slice(cut).join(' '), capWords: second, start: at, length: t.start + t.length - at };
  return texts.flatMap((x) => (x.id === id ? [a, b] : [x]));
}

/**
 * A caption's words changed by hand: its heard words follow, one to one when the count is the same, else spread over
 * its time — so grouping again later keeps the correction.
 */
export function editWords(texts: readonly ReelText[], id: number, text: string): ReelText[] {
  return texts.map((t) => {
    if (t.id !== id || !t.capWords?.length) return t.id === id ? { ...t, text } : t;
    const shown = text.trim().split(/\s+/).filter(Boolean);
    if (!shown.length) return { ...t, text };
    const s = t.capWords[0].s, e = t.capWords[t.capWords.length - 1].e;
    const capWords = shown.length === t.capWords.length
      ? t.capWords.map((w, i) => ({ ...w, w: shown[i] }))
      : shown.map((w, i) => ({ s: s + ((e - s) * i) / shown.length, e: s + ((e - s) * (i + 1)) / shown.length, w }));
    return { ...t, text: shown.join(' '), capWords };
  });
}

/** The words of a Whisper word-by-word SRT (one word a block): from … to, the word. */
export function wordsFromSrt(srt: string): CapWord[] {
  const out: CapWord[] = [];
  const tm = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
  for (const block of srt.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => l.includes('-->'));
    const m = i >= 0 ? /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[i]) : null;
    if (!m) continue;
    const w = lines.slice(i + 1).join(' ').trim();
    if (!w || /^[[(].*[\])]$/.test(w)) continue;
    out.push({ s: tm(m[1], m[2], m[3], m[4]), e: tm(m[5], m[6], m[7], m[8]), w });
  }
  return out.sort((a, b) => a.s - b.s);
}

/** A "word" lasting longer than this (s) is Whisper guessing over music, not a word: left out. */
export const LONGEST_WORD = 4;

/** The words heard, without "words" stretched over music (Whisper guessing where nobody speaks). */
export const dropStretched = (words: readonly CapWord[]): CapWord[] => words.filter((w) => w.e - w.s <= LONGEST_WORD);

/**
 * Whether a piece's words look like Whisper lost its way: letters of other alphabets (neither Tamil nor English), or
 * the same word again and again. Such a piece is heard again another way.
 */
export function looksLost(words: readonly CapWord[]): boolean {
  const text = words.map((w) => w.w).join(' ');
  const strange = (text.match(/[^஀-௿A-Za-z0-9\s.,?!'’"“”\-–:;%&/()]/g) ?? []).length;
  if (strange > 2) return true;
  let run = 1;
  for (let i = 1; i < words.length; i++) { run = words[i].w === words[i - 1].w ? run + 1 : 1; if (run >= 4) return true; }
  return false;
}

/**
 * Pieces to hear a part in: about 24 s each, overlapping (speech under music has few pauses to cut at). Each piece
 * after the first starts at the quietest moment near its planned start (`quiet`: a time near the one given; starting
 * in the middle of a word makes Whisper lose the rest — measured: 56 words from a quiet start, 18 from mid-word). A
 * word is kept from the piece whose own stretch it falls in: [keepFrom, keepTo), halfway through each overlap.
 */
export function pieces(length: number, quiet: (near: number) => number = (t) => t, len = 24, step = 20): Array<{ from: number; length: number; keepFrom: number; keepTo: number }> {
  const starts = [0];
  while (starts[starts.length - 1] + len < length - 1e-6) {
    const prev = starts[starts.length - 1];
    // The last piece is a whole one, counted back from the end: a short last piece (mostly closing music) gives
    // Whisper too little speech and it guesses (measured on the sample).
    if (length - len <= prev + step) { starts.push(Math.max(prev + 1, length - len)); break; }
    starts.push(Math.max(prev + len / 2, Math.min(prev + len - 2, quiet(prev + step))));
  }
  return starts.map((a, i) => {
    const b = Math.min(length, a + len), next = starts[i + 1];
    const prevEnd = i ? Math.min(length, starts[i - 1] + len) : 0;
    return { from: a, length: b - a, keepFrom: i ? (a + prevEnd) / 2 : 0, keepTo: next === undefined ? Infinity : (next + b) / 2 };
  });
}

/**
 * The quietest moment within [near - before, near + after] of a sound's loudness (one value every `frame` s), judged
 * over a short stretch so a single quiet sample does not count; `near` when there is nothing to judge.
 */
export function quietNear(loud: ArrayLike<number>, frame: number, near: number, before = 2.5, after = 1.5, smooth = 0.12): number {
  const at = (t: number) => Math.round(t / frame), w = Math.max(1, Math.round(smooth / frame));
  let best = near, low = Infinity;
  for (let i = Math.max(w, at(near - before)); i <= Math.min(loud.length - 1 - w, at(near + after)); i++) {
    let sum = 0;
    for (let k = -w; k <= w; k++) sum += loud[i + k];
    if (sum < low) { low = sum; best = i * frame; }
  }
  return best;
}

/** Whether a piece gave too few words for its stretch (Whisper stopped early): fewer than 1 a second where it was loud. */
export function tooFewWords(words: readonly CapWord[], from: number, to: number, loudShare: number): boolean {
  const span = Math.max(0.1, to - from), n = words.filter((w) => w.s >= from && w.s < to).length;
  return loudShare > 0.5 && n / span < 1;
}
