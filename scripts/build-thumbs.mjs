// Builds build/thumbs/VisaiThumbs.dll from scripts/thumbs/VisaiThumbs.cpp with Microsoft's C++ compiler
// (Visual Studio Build Tools, free): File Explorer pictures for videos Windows cannot read. No added library; the C++
// runtime is built in (/MT), so nothing else has to be installed. electron-builder puts it next to Media Edit.exe.
// `node scripts/build-thumbs.mjs --check` also builds the developer check program (build/thumbs/thumbs-check.exe).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vswhere = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
if (!existsSync(vswhere)) { console.error('build-thumbs: Visual Studio Build Tools (C++) were not found.'); process.exit(1); }
const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
const vcvars = join(vs, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
if (!vs || !existsSync(vcvars)) { console.error('build-thumbs: the C++ tools (vcvars64.bat) were not found.'); process.exit(1); }

const src = join(root, 'scripts', 'thumbs');
const out = join(root, 'build', 'thumbs');
const obj = join(out, 'obj');
mkdirSync(obj, { recursive: true });
const dll = join(out, 'VisaiThumbs.dll');
const check = process.argv.includes('--check');

const flags = '/nologo /O2 /MT /EHsc /W4 /WX /permissive- /std:c++17 /DUNICODE /D_UNICODE /guard:cf /Qspectre-';
const lines = [
  '@echo off',
  `call "${vcvars}" >nul || exit /b 1`,
  `rc /nologo /fo "${join(obj, 'VisaiThumbs.res')}" "${join(src, 'VisaiThumbs.rc')}" || exit /b 1`,
  `cl ${flags} /Fo"${obj}\\\\" "${join(src, 'VisaiThumbs.cpp')}" "${join(obj, 'VisaiThumbs.res')}" /LD /Fe"${dll}" /link /DEF:"${join(src, 'VisaiThumbs.def')}" /DYNAMICBASE /NXCOMPAT /HIGHENTROPYVA /GUARD:CF /CETCOMPAT || exit /b 1`,
];
if (check) lines.push(`cl ${flags} /Fo"${obj}\\\\" "${join(src, 'thumbs-check.cpp')}" /Fe"${join(out, 'thumbs-check.exe')}" || exit /b 1`);
const bat = join(obj, 'build.cmd');
writeFileSync(bat, lines.join('\r\n') + '\r\n');
execFileSync('cmd.exe', ['/d', '/c', bat], { stdio: 'inherit' });
console.log(`build-thumbs: VisaiThumbs.dll made (${Math.round(statSync(dll).size / 1024)} KB).`);
