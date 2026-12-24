// Ctrl+C in the gallery: the selected files on the Windows clipboard as files, as
// Explorer's Copy does, to paste in Explorer, another program, an e-mail… Only the clipboard changes: nothing is copied or
// moved until someone pastes. Windows' own PowerShell does it (Set-Clipboard -LiteralPath), given the list in a file
// so no name is ever read as a command.
import { app } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX = 5000;

export function copyFilesToClipboard(paths: unknown): Promise<{ ok: boolean; count: number; error?: string }> {
  const list = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && existsSync(p)).slice(0, MAX);
  if (!list.length) return Promise.resolve({ ok: false, count: 0, error: 'No files to copy.' });
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, count: 0, error: 'Copying files works on Windows.' });
  const dir = join(app.getPath('temp'), 'visai-clipboard');
  mkdirSync(dir, { recursive: true });
  const listFile = join(dir, `files-${Date.now()}.txt`);
  writeFileSync(listFile, list.join('\r\n'), 'utf8');
  const script = `$p = Get-Content -LiteralPath '${listFile.replace(/'/g, "''")}' -Encoding UTF8; Set-Clipboard -LiteralPath $p`;
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true });
    let err = '';
    ps.stderr.on('data', (d: Buffer) => { err = (err + d.toString('utf8')).slice(-500); });
    const done = (ok: boolean, error?: string) => { rmSync(listFile, { force: true }); resolve({ ok, count: ok ? list.length : 0, ...(error ? { error } : {}) }); };
    ps.on('error', (e) => done(false, e.message));
    ps.on('close', (code) => done(code === 0, code === 0 ? undefined : err.trim() || 'The files could not be put on the clipboard.'));
  });
}
