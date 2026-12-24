// Builds build/decode/VisaiDecode.exe from scripts/decode/VisaiDecode.cpp with Microsoft's C++ compiler
// (Visual Studio Build Tools, free): AAC sound through Windows' own decoder. No added library; the C++ runtime is
// built in (/MT). electron-builder puts it next to Media Edit.exe.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vswhere = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
if (!existsSync(vswhere)) { console.error('build-decode: Visual Studio Build Tools (C++) were not found.'); process.exit(1); }
const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
const vcvars = join(vs, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
if (!vs || !existsSync(vcvars)) { console.error('build-decode: the C++ tools (vcvars64.bat) were not found.'); process.exit(1); }

const src = join(root, 'scripts', 'decode'), out = join(root, 'build', 'decode'), obj = join(out, 'obj');
mkdirSync(obj, { recursive: true });
const exe = join(out, 'VisaiDecode.exe');
const lines = [
  '@echo off',
  `call "${vcvars}" >nul || exit /b 1`,
  `rc /nologo /fo "${join(obj, 'VisaiDecode.res')}" "${join(src, 'VisaiDecode.rc')}" || exit /b 1`,
  `cl /nologo /O2 /MT /EHsc /W4 /WX /permissive- /std:c++17 /DUNICODE /D_UNICODE /guard:cf /Qspectre- /Fo"${obj}\\\\" "${join(src, 'VisaiDecode.cpp')}" "${join(obj, 'VisaiDecode.res')}" /Fe"${exe}" /link /SUBSYSTEM:CONSOLE /DYNAMICBASE /NXCOMPAT /HIGHENTROPYVA /GUARD:CF /CETCOMPAT || exit /b 1`,
];
const bat = join(obj, 'build.cmd');
writeFileSync(bat, lines.join('\r\n') + '\r\n');
execFileSync('cmd.exe', ['/d', '/c', bat], { stdio: 'inherit' });
console.log(`build-decode: VisaiDecode.exe made (${Math.round(statSync(exe).size / 1024)} KB).`);
