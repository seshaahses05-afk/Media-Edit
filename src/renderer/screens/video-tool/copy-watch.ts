// Editing copies in the Video tool: in Light mode a heavy video asks for a small
// copy when it opens; the header shows how it is going, and once it is ready the preview switches to it at the same
// place. Exports always read the original.
import type { CopyStatus } from '../../../core/perf/copies.js';
import { api } from '../../api.js';
import { h } from '../../lib/dom.js';
import { light } from '../../lib/perf.js';

export class CopyWatch {
  private s: CopyStatus | null = null;

  /** `changed(ready)`: the status moved on; `ready` the moment the copy is there. */
  constructor(private readonly path: () => string, private readonly changed: (ready: boolean) => void) {
    api.onCopyChanged((s) => {
      if (s.path.toLowerCase() !== this.path().toLowerCase()) return;
      const was = this.s?.state;
      this.s = s;
      this.changed(s.state === 'ready' && was !== 'ready');
    });
  }

  async open(path: string): Promise<void> {
    this.s = null;
    if (!light()) return;
    const s = await api.copyWant(path).catch(() => null);
    if (path !== this.path()) return;
    this.s = s;
    this.changed(false);
  }

  /** The small copy is there to play. */
  get ready(): boolean { return this.s?.state === 'ready'; }

  /** "EDITING COPY 40 %" while it is made, "EDITING COPY" once it plays; nothing otherwise. */
  badge(): HTMLElement | null {
    const s = this.s;
    if (!s || (s.state !== 'waiting' && s.state !== 'making' && s.state !== 'ready')) return null;
    const ready = s.state === 'ready';
    return h('span', {
      class: 'badge copy' + (ready ? ' on' : ''),
      title: ready ? 'Light mode: playing a small editing copy. Exports use the original.' : 'Light mode: a small editing copy is being made for smooth playing.',
    }, ready ? 'EDITING COPY' : `EDITING COPY ${Math.round(s.fraction * 100)}%`);
  }
}

/** Plays `v` from `url` again at the same place (and playing if it was), e.g. once an editing copy is ready. */
export function reloadAt(v: HTMLVideoElement, url: string): void {
  const t = v.currentTime, paused = v.paused;
  v.addEventListener('loadedmetadata', () => { v.currentTime = t; if (!paused) void v.play().catch(() => undefined); }, { once: true });
  v.src = url;
}
