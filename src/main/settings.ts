// Small app settings file (FFmpeg location, layout, shortcuts) in the app's own data folder.
// Per-file notes, tags and stars are never written to disk.
import { app } from 'electron';
import { mkdirSync } from 'node:fs';
import { isObject, readSafe, writeSafe, type ReadProblem } from './safe-json.js';
import { join } from 'node:path';

export interface Settings {
  ffmpegPath?: string;
  /** Organizer layout: open panels, pins, view, tile size, sort (compact layout brief §8). */
  ui?: Record<string, unknown>;
  /** Video tool choices: last fades, save mode, format, ratio, name pattern (VIDEO_TAB_SPEC §10). */
  videoTool?: Record<string, unknown>;
  /** Auto captions: the user's Whisper model file and the last language choice. */
  captions?: { model?: string; language?: string; translate?: boolean };
  /** Thunglish caption: its own model (a Large one) and words at a time, apart from Auto captions'. */
  thunglish?: { model?: string; words?: number };
  /** Save to: the folder every export goes to; none = next to the original. */
  exportFolder?: string;
  /** Light mode: the user's choice; none = by itself on a weak PC. */
  lightMode?: 'on' | 'off';
  /** Media Edit projects opened or saved last, newest first. */
  recentProjects?: string[];
  /** Keyboard shortcuts someone changed: action → keys; the rest are the default ones. */
  keymap?: Record<string, string[]>;
  /** Background checks: fastest, balanced (default) or gentle. */
  backgroundChecks?: 'fastest' | 'balanced' | 'gentle';
}

function file(): string {
  return join(app.getPath('userData'), 'settings.json');
}

/** What happened to a damaged settings file this session, told once at start. */
let problem: { kind: ReadProblem; setAside?: string } | null = null;

export function loadSettings(): Settings {
  // A damaged file is set aside and the last good copy used; it was read as empty and then overwritten.
  const r = readSafe<Settings>(file(), (v): v is Settings => isObject(v), {});
  if (r.problem && !problem) problem = { kind: r.problem, setAside: r.setAside };
  return r.value;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch };
  mkdirSync(app.getPath('userData'), { recursive: true });
  writeSafe(file(), JSON.stringify(next, null, 2));
  return next;
}

/** A damaged settings file found this session (once): restored from the last good copy, or reset. */
export function settingsProblem(): { kind: ReadProblem; setAside?: string } | null {
  return problem;
}
