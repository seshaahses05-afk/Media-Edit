// The app's icon, the M logo (scripts/make-icon.mjs) for every window: the title bar, the taskbar and
// Alt+Tab. Undefined when the file is missing, so a window still opens (with Windows' own icon).
import { app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function appIcon(): string | undefined {
  const p = join(app.getAppPath(), 'dist', 'web', 'renderer', 'brand', 'app-icon.ico');
  return existsSync(p) ? p : undefined;
}
