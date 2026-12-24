// File-extension tables that decide which files the Organizer shows and how.
// Non-media files are hidden for now (pending).

export type MediaKind = 'video' | 'image' | 'audio';

const VIDEO = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mxf', 'mts', 'm2ts', 'wmv', 'mpg', 'mpeg', '3gp',
  // More formats: played with live conversion by the user's FFmpeg.
  'flv', 'f4v', 'ts', 'm2t', 'vob', 'ogv', 'asf', 'dv', 'divx', 'rm', 'rmvb', 'mod', 'tod'];
const IMAGE = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'ico', 'webp', 'avif', 'svg', 'tif', 'tiff', 'heic', 'heif',
  'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'dng', 'psd', 'psb'];
const AUDIO = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'aif', 'aiff', 'wma',
  'ac3', 'dts', 'amr', 'ape', 'wv', 'mka', 'caf', 'au', 'mp2', 'm4b', 'oga'];

const KIND = new Map<string, MediaKind>();
for (const e of VIDEO) KIND.set(e, 'video');
for (const e of IMAGE) KIND.set(e, 'image');
for (const e of AUDIO) KIND.set(e, 'audio');

/** Formats the built-in display engine can show without FFmpeg. */
const NATIVE_PREVIEW = new Set(['mp4', 'm4v', 'mov', 'webm', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'ico', 'webp', 'avif', 'svg',
  'mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'm4b', 'oga']);

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon',
  webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  m4b: 'audio/mp4', oga: 'audio/ogg',
};

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function kindOf(name: string): MediaKind | null {
  return KIND.get(extOf(name)) ?? null;
}

export function canPreviewNatively(name: string): boolean {
  return NATIVE_PREVIEW.has(extOf(name));
}

export function mimeOf(name: string): string {
  return MIME[extOf(name)] ?? 'application/octet-stream';
}

/** Containers our own MP4/MOV header reader understands. */
export function isIsoMedia(name: string): boolean {
  return ['mp4', 'm4v', 'mov', 'm4a', 'm4b', '3gp'].includes(extOf(name));
}
