// Small frames for the timeline strip, taken with a hidden video element (works without FFmpeg).
// Kept for the session so reopening a video is instant.

const cache = new Map<string, string[]>();

/** Calls `onFrame` as each of `count` evenly spaced frames is ready; stops when `isStale()` turns true. */
export async function timelineThumbs(url: string, duration: number, count: number, onFrame: (all: string[]) => void, isStale: () => boolean): Promise<void> {
  const key = `${url}#${count}`;
  const hit = cache.get(key);
  if (hit) { onFrame(hit); return; }
  const out = new Array<string>(count).fill('');
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  const canvas = document.createElement('canvas');
  try {
    await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('cannot read')); });
    const w = 160, hh = Math.max(1, Math.round((160 * (v.videoHeight || 9)) / (v.videoWidth || 16)));
    canvas.width = w;
    canvas.height = hh;
    const ctx = canvas.getContext('2d')!;
    for (let i = 0; i < count; i++) {
      if (isStale()) return;
      const t = Math.min(Math.max(0, duration - 0.1), ((i + 0.5) / count) * duration);
      await new Promise<void>((res) => {
        const done = () => { v.removeEventListener('seeked', done); clearTimeout(timer); res(); };
        const timer = window.setTimeout(done, 4000);
        v.addEventListener('seeked', done);
        v.currentTime = t;
      });
      ctx.drawImage(v, 0, 0, w, hh);
      out[i] = canvas.toDataURL('image/jpeg', 0.7);
      onFrame(out.slice());
    }
    cache.set(key, out);
  } catch {
    // No picture (audio-only or unsupported): the strip stays plain.
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}
