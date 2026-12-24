// The Playback pack. Media Edit ships Electron's patent-free playback file
// (ffmpeg.dll without H.264, H.265 / HEVC or AAC). The full playback file, which plays MP4, MOV and phone videos, is
// not handed out by VISAI Studio: the user downloads Electron's own package from Electron's official page and Help ›
// Playback Setup takes only that one file out of it, after checking it is byte for byte Electron's original.
// Both fingerprints belong to this Electron version; scripts/free-ffmpeg.mjs stops the build when Electron changes.

export const PACK_ELECTRON = '45.0.0';
/** SHA-256 of Electron 45.0.0's full ffmpeg.dll (Windows x64), the one inside the official package. */
export const PACK_FULL_SHA256 = 'cdf2b70f0f0a97c9840af1466dd86a90e564c98f6892d783635cf9c3b303d613';
/** SHA-256 of Electron 45.0.0's patent-free ffmpeg.dll (ffmpeg-v45.0.0-win32-x64.zip), the one shipped. */
export const PACK_FREE_SHA256 = 'eabaf964820c049ccf47989c7bbaa8fb09b23d4d241585dce65b9f417fdd203f';
/** The file the user downloads, and Electron's official page for it (the only page the app opens for this). */
export const PACK_ZIP_NAME = `electron-v${PACK_ELECTRON}-win32-x64.zip`;
export const PACK_PAGE_URL = `https://github.com/electron/electron/releases/tag/v${PACK_ELECTRON}`;

/**
 * How a file's sound plays here: `ok`, `ffmpeg` (silent as it is, but the user's FFmpeg can convert it while it
 * plays), or `pack` (only with the Playback pack).
 */
export type SoundWay = 'ok' | 'ffmpeg' | 'pack';

/**
 * What plays here: `full` (the pack is installed, or a developer run, which has Electron's full file), `free` (only the
 * patent-free formats: WebM, MP3, WAV, FLAC, Ogg, Opus), or `unknown` (some other playback file; treated as free).
 */
export type PackState = 'full' | 'free' | 'unknown';

export interface PackStatus {
  state: PackState;
  /** A developer run from the project folder: the pack is not used. */
  dev: boolean;
  electron: string;
  zipName: string;
  pageUrl: string;
  /** The patent-free file is kept, so the pack can be taken out again (Undo). */
  canRemove: boolean;
  /** AAC sound plays through Windows' own decoder without the pack. */
  windowsSound?: boolean;
  /** Installed or removed; takes effect when Media Edit starts again. */
  restartNeeded: boolean;
}
