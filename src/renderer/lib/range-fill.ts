// Thin sliders: the track is a hairline whose left part is filled in the accent colour up to the
// value. CSS cannot know the value, so this keeps a --fill percentage on every slider in the page.

export function syncRange(el: HTMLInputElement): void {
  const min = Number(el.min || 0), max = Number(el.max || 100), v = Number(el.value);
  const pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
  el.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function syncAll(root: ParentNode): void {
  root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(syncRange);
}

/** Call once per window: fills sliders now, when they are added, and when they are moved. */
export function installRangeFill(): void {
  document.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t instanceof HTMLInputElement && t.type === 'range') syncRange(t);
  }, true);
  new MutationObserver((records) => {
    for (const r of records) {
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLInputElement && n.type === 'range') syncRange(n);
        else if (n instanceof Element) syncAll(n);
      });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  syncAll(document);
}
