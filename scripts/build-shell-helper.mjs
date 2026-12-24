// Builds build/shell-helper/VisaiShell.exe from scripts/shell-helper/VisaiShell.cs with the C# compiler
// that is part of Windows (.NET Framework 4): no added library. It is the media gallery's File Explorer options (Open
// with, Copy, Properties, Show more options); electron-builder puts it next to Media Edit.exe.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const csc = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
if (!existsSync(csc)) { console.error('build-shell-helper: the Windows C# compiler (.NET Framework 4) was not found.'); process.exit(1); }
const out = join(root, 'build', 'shell-helper');
mkdirSync(out, { recursive: true });
const exe = join(out, 'VisaiShell.exe');
execFileSync(csc, [
  '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu',
  `/win32icon:${join(root, 'src', 'renderer', 'brand', 'app-icon.ico')}`,
  `/out:${exe}`, '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
  join(root, 'scripts', 'shell-helper', 'VisaiShell.cs'),
], { stdio: 'inherit' });
console.log(`build-shell-helper: VisaiShell.exe made (${Math.round(statSync(exe).size / 1024)} KB).`);
