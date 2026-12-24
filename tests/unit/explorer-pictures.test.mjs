// Video pictures in File Explorer: the FFmpeg path told to the picture maker, and the installer's entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fullFfmpegPath } from '../../dist/node/main/explorer-pictures.js';

test('FFmpeg found by name is told with its full path; a missing one is not told', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vo-ff-'));
  try {
    const exe = join(dir, 'ffmpeg.exe');
    writeFileSync(exe, '');
    assert.equal(fullFfmpegPath(exe), exe);
    assert.equal(fullFfmpegPath('ffmpeg.exe', { PATH: ['', 'relative\\bin', dir].join(delimiter) }), exe);
    assert.equal(fullFfmpegPath('ffmpeg.exe', { PATH: '' }), null);
    assert.equal(fullFfmpegPath(join(dir, 'nothing.exe')), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('installer: each video type keeps the picture maker it had and gets it back on uninstall', () => {
  execFileSync(process.execPath, ['scripts/make-installer-nsh.mjs'], { stdio: 'pipe' });
  const nsh = readFileSync('build/installer.nsh', 'utf8');
  const [install, uninstall] = nsh.split('!macro customUnInstall');
  for (const part of [install, uninstall]) {
    assert.equal((part.match(/^\s*Push /gm) ?? []).length, (part.match(/^\s*Pop /gm) ?? []).length, 'Push and Pop pair up');
    const labels = part.match(/^vt_\w+:/gm) ?? [];
    assert.equal(new Set(labels).size, labels.length, 'each label once');
    for (const jump of part.matchAll(/\b(vt_\w+)\s*$/gm)) assert.ok(labels.includes(jump[1] + ':'), `label ${jump[1]} exists`);
  }
  for (const t of ['mp4', 'mov', 'mxf', 'mts']) {
    assert.match(install, new RegExp(`WriteRegStr SHCTX "Software\\\\VISAI Studio\\\\Media Edit\\\\ExplorerPictures" "\\.${t}" "\\$0"`));
    assert.match(uninstall, new RegExp(`vt_done_${t}:`));
  }
  // Every video type, plain pictures (no film strip, no app logo); Windows' "video" group is kept and put back.
  for (const t of ['ts', 'wmv', 'vob', 'mod', 'mxf']) {
    assert.match(install, new RegExp(`Classes\\\\\\.${t}\\\\ShellEx\\\\`));
    assert.match(install, new RegExp(`SystemFileAssociations\\\\\\.${t}" "Treatment" 0`));
    assert.match(install, new RegExp(`SystemFileAssociations\\\\\\.${t}" "TypeOverlay" ""`));
    assert.match(uninstall, new RegExp(`DeleteRegKey /ifempty SHCTX "Software\\\\Classes\\\\SystemFileAssociations\\\\\\.${t}"`));
  }
  // Sound files get waveform pictures, plain too; Windows' "audio" group is kept and put back.
  const dll = readFileSync('scripts/thumbs/VisaiThumbs.cpp', 'utf8');
  const dllSounds = [...dll.match(/SOUND_TYPES\[\] = \{([^}]*)\}/)[1].matchAll(/L"\.(\w+)"/g)].map((m) => m[1]);
  for (const t of ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'wma', 'aif', 'aiff']) {
    assert.ok(dllSounds.includes(t), `the DLL draws a waveform for .${t}`);
    assert.match(install, new RegExp(`Classes\\\\\\.${t}\\\\ShellEx\\\\`));
    assert.match(install, new RegExp(`SystemFileAssociations\\\\\\.${t}" "TypeOverlay" ""`));
  }
  // Images Windows often cannot show and PDF; the DLL knows the same image types.
  const dllImages = [...dll.match(/IMAGE_TYPES\[\] = \{([^}]*)\}/)[1].matchAll(/L"\.(\w+)"/g)].map((m) => m[1]);
  for (const t of ['heic', 'webp', 'psd', 'tga', 'exr', 'pdf']) {
    if (t !== 'pdf') assert.ok(dllImages.includes(t), `the DLL treats .${t} as an image`);
    assert.match(install, new RegExp(`Classes\\\\\\.${t}\\\\ShellEx\\\\`));
    assert.match(install, new RegExp(`SystemFileAssociations\\\\\\.${t}" "TypeOverlay" ""`));
  }
  for (const t of ['jpg', 'png', 'tif', 'cr3', 'dng']) assert.doesNotMatch(install, new RegExp(`Classes\\\\\\.${t}\\\\ShellEx\\\\`), `.${t} is left to Windows`);
  assert.match(dll, /if \(ext == L"\.pdf"\) return Kind::Pdf;/);
  assert.match(install, /WriteRegDWORD SHCTX "Software\\Classes\\SystemFileAssociations\\audio" "Treatment" 0/);
  assert.match(uninstall, /WriteRegStr SHCTX "Software\\Classes\\SystemFileAssociations\\audio" "TypeOverlay" "\$1"/);
  assert.match(install, /WriteRegStr SHCTX "Software\\VISAI Studio\\Media Edit\\ExplorerPictures" "video\.Treatment" "\$0"/);
  assert.match(install, /WriteRegDWORD SHCTX "Software\\Classes\\SystemFileAssociations\\video" "Treatment" 0/);
  assert.match(uninstall, /WriteRegDWORD SHCTX "Software\\Classes\\SystemFileAssociations\\video" "Treatment" \$0/);
  assert.ok(uninstall.indexOf('vt_video_back:') < uninstall.indexOf('DeleteRegKey SHCTX "Software\\VISAI Studio\\Media Edit\\ExplorerPictures"'), 'the kept values are read before they are removed');
  // An installed copy under the earlier name is replaced in a folder with the new name.
  assert.match(install, /StrCmp \$0 "\\Visai Media" 0 \+3/);
  assert.match(install, /StrCpy \$INSTDIR "\$0\\Media Edit"/);
  // Only file pictures are added: no right-click entry, no "Open with" program, no shortcut.
  assert.doesNotMatch(nsh, /Player|OpenWithProgids|RegisteredApplications|CreateShortCut/);
  assert.match(install, /"DisableProcessIsolation" 1/);
  assert.match(uninstall, /DeleteRegKey SHCTX "Software\\Classes\\CLSID\\\{B06E9EF3-940B-457D-9AB2-7BBCB61C4F39\}"/);
  assert.match(uninstall, /Delete \/REBOOTOK \$2/);
});
