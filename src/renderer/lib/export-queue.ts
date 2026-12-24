// The export queue as the window sees it (jobs run in the app process, one at a time).
import type { ExportItem } from '../../shared/types.js';
import { api } from '../api.js';

let items: ExportItem[] = [];
const listeners = new Set<() => void>();

export function exportItems(): ExportItem[] {
  return items;
}

/** Jobs running or waiting. */
export function activeExports(): ExportItem[] {
  return items.filter((i) => i.status === 'running' || i.status === 'waiting');
}

export function onExportsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function initExports(): Promise<void> {
  api.onExportChanged((next) => { items = next; for (const fn of listeners) fn(); });
  items = await api.exportList().catch(() => []);
  for (const fn of listeners) fn();
}

/** "Export queue: 1 running · 2 waiting" for the status bar. */
export function queueSummary(): string {
  const run = items.filter((i) => i.status === 'running').length;
  const wait = items.filter((i) => i.status === 'waiting').length;
  if (!run && !wait) {
    const done = items.filter((i) => i.status === 'done').length;
    return done ? `Export queue: ${done} done` : 'Export queue: empty';
  }
  const cur = items.find((i) => i.status === 'running');
  return `Export queue: ${run ? `exporting ${Math.round((cur?.progress ?? 0) * 100)}%` : ''}${run && wait ? ' · ' : ''}${wait ? `${wait} waiting` : ''}`;
}
