// Writes build/installer.nsh for the Windows installer (electron-builder, NSIS). Media Edit installs for all users of
// the PC, so the keys go to SHCTX: HKEY_LOCAL_MACHINE for an all-users install. The installer adds only the file
// pictures in File Explorer (VisaiThumbs.dll); uninstall removes exactly those keys and puts back what was there.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Video pictures in File Explorer: VisaiThumbs.dll, registered as each video type's picture maker. The one that
// was there (Windows' own) is kept in Media Edit's key first: the DLL asks it first, and uninstall puts it back.
// It runs where Windows asks for the picture (DisableProcessIsolation), as Windows' own video picture maker does,
// because it needs the file's full path for FFmpeg.
const THUMBS_CLSID = '{B06E9EF3-940B-457D-9AB2-7BBCB61C4F39}';
const THUMBS_DLL = '$INSTDIR\\VisaiThumbs.dll';
const THUMBS_KEEP = 'Software\\VISAI Studio\\Media Edit\\ExplorerPictures';
const THUMB_HANDLER = '{e357fccd-a995-4576-b01f-234630154e96}';
// Every video type: the usual video types and other camera and video types FFmpeg reads.
// A .ts file that is program code, not video, is left alone by the DLL (it checks the file starts like a video stream).
// Sound files: a waveform picture, as in the gallery.
const SOUND_TYPES = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'wma', 'aif', 'aiff'];
const VIDEO_TYPES = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'mxf', 'mts', 'm2ts', 'wmv', 'mpg', 'mpeg', '3gp', 'flv', 'ts', 'vob',
  'mod', 'tod', 'dv', 'm2t', 'm2v', 'mpv', 'mpe', 'ogv', '3g2', 'f4v', 'asf', 'divx', 'rm', 'rmvb', 'wtv'];
// Images Windows often cannot show, and PDF: Windows' own picture maker first, then FFmpeg for the image, Windows' own
// PDF reader for the first page.
// Common images (JPG, PNG, TIFF...) and camera RAW files are left to Windows.
const IMAGE_TYPES = ['heic', 'heif', 'avif', 'webp', 'psd', 'tga', 'exr', 'dds', 'jxl', 'jp2', 'hdr', 'dpx'];
const DOC_TYPES = ['pdf'];
const THUMB_TYPES = [...VIDEO_TYPES, ...SOUND_TYPES, ...IMAGE_TYPES, ...DOC_TYPES];
if (new Set(THUMB_TYPES).size !== THUMB_TYPES.length || !THUMB_TYPES.every((t) => /^[a-z0-9]+$/.test(t))) throw new Error('make-installer-nsh: bad picture type list');
const thumbKey = (t) => `Software\\Classes\\.${t}\\ShellEx\\${THUMB_HANDLER}`;
// Only the picture: no film strip (Treatment 0)
// and no app logo in the corner (TypeOverlay empty). Windows reads these only for the whole PC: for each type
// (Media Edit's own values) and for Windows' "video" and "audio" groups, whose old values are kept and put back on
// uninstall.
const PLAIN_KEY = (t) => `Software\\Classes\\SystemFileAssociations\\.${t}`;
const GROUPS = ['video', 'audio'];
const groupKey = (g) => `Software\\Classes\\SystemFileAssociations\\${g}`;
const plainInstall = [
  ...GROUPS.flatMap((g) => [
    `  ReadRegStr $0 SHCTX "${THUMBS_KEEP}" "${g}.kept"`,
    `  StrCmp $0 "1" vt_${g}_kept`,
    '  ClearErrors',
    `  ReadRegDWORD $0 SHCTX "${groupKey(g)}" "Treatment"`,
    '  IfErrors 0 +2',
    '  StrCpy $0 ""',
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" "${g}.Treatment" "$0"`,
    '  ClearErrors',
    `  ReadRegStr $0 SHCTX "${groupKey(g)}" "TypeOverlay"`,
    `  IfErrors vt_${g}_overlay_none`,
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" "${g}.TypeOverlay" "$0"`,
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" "${g}.TypeOverlay.had" "1"`,
    `  Goto vt_${g}_overlay_kept`,
    `vt_${g}_overlay_none:`,
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" "${g}.TypeOverlay.had" "0"`,
    `vt_${g}_overlay_kept:`,
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" "${g}.kept" "1"`,
    `vt_${g}_kept:`,
    `  WriteRegDWORD SHCTX "${groupKey(g)}" "Treatment" 0`,
    `  WriteRegStr SHCTX "${groupKey(g)}" "TypeOverlay" ""`,
  ]),
  ...THUMB_TYPES.flatMap((t) => [
    `  WriteRegDWORD SHCTX "${PLAIN_KEY(t)}" "Treatment" 0`,
    `  WriteRegStr SHCTX "${PLAIN_KEY(t)}" "TypeOverlay" ""`,
  ]),
];
const plainUninstall = [
  ...GROUPS.flatMap((g) => [
    `  ReadRegStr $0 SHCTX "${THUMBS_KEEP}" "${g}.kept"`,
    `  StrCmp $0 "1" 0 vt_${g}_back`,
    `  ReadRegStr $0 SHCTX "${THUMBS_KEEP}" "${g}.Treatment"`,
    `  StrCmp $0 "" 0 vt_${g}_treatment_old`,
    `  DeleteRegValue SHCTX "${groupKey(g)}" "Treatment"`,
    `  Goto vt_${g}_treatment_back`,
    `vt_${g}_treatment_old:`,
    `  WriteRegDWORD SHCTX "${groupKey(g)}" "Treatment" $0`,
    `vt_${g}_treatment_back:`,
    `  ReadRegStr $0 SHCTX "${THUMBS_KEEP}" "${g}.TypeOverlay.had"`,
    `  StrCmp $0 "1" 0 vt_${g}_overlay_drop`,
    `  ReadRegStr $1 SHCTX "${THUMBS_KEEP}" "${g}.TypeOverlay"`,
    `  WriteRegStr SHCTX "${groupKey(g)}" "TypeOverlay" "$1"`,
    `  Goto vt_${g}_back`,
    `vt_${g}_overlay_drop:`,
    `  DeleteRegValue SHCTX "${groupKey(g)}" "TypeOverlay"`,
    `vt_${g}_back:`,
  ]),
  ...THUMB_TYPES.flatMap((t) => [
    `  DeleteRegValue SHCTX "${PLAIN_KEY(t)}" "Treatment"`,
    `  DeleteRegValue SHCTX "${PLAIN_KEY(t)}" "TypeOverlay"`,
    `  DeleteRegKey /ifempty SHCTX "${PLAIN_KEY(t)}"`,
  ]),
];
const thumbsInstall = [
  '  ; Video, sound, image and PDF pictures in File Explorer.',
  '  Push $0',
  ...plainInstall,
  `  WriteRegStr SHCTX "Software\\Classes\\CLSID\\${THUMBS_CLSID}" "" "Media Edit video pictures"`,
  `  WriteRegDWORD SHCTX "Software\\Classes\\CLSID\\${THUMBS_CLSID}" "DisableProcessIsolation" 1`,
  `  WriteRegStr SHCTX "Software\\Classes\\CLSID\\${THUMBS_CLSID}\\InprocServer32" "" "${THUMBS_DLL}"`,
  `  WriteRegStr SHCTX "Software\\Classes\\CLSID\\${THUMBS_CLSID}\\InprocServer32" "ThreadingModel" "Apartment"`,
  `  WriteRegStr SHCTX "Software\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved" "${THUMBS_CLSID}" "Media Edit video pictures"`,
  ...THUMB_TYPES.flatMap((t) => [
    `  ReadRegStr $0 SHCTX "${thumbKey(t)}" ""`,
    `  StrCmp $0 "${THUMBS_CLSID}" vt_have_${t}`,
    `  WriteRegStr SHCTX "${THUMBS_KEEP}" ".${t}" "$0"`,
    `vt_have_${t}:`,
    `  WriteRegStr SHCTX "${thumbKey(t)}" "" "${THUMBS_CLSID}"`,
  ]),
  '  Pop $0',
];
const thumbsUninstall = [
  '  ; Video pictures: each type gets back the picture maker it had (none: the entry goes); only where it is still ours.',
  '  Push $0',
  '  Push $1',
  '  Push $2',
  ...THUMB_TYPES.flatMap((t) => [
    `  ReadRegStr $0 SHCTX "${thumbKey(t)}" ""`,
    `  StrCmp $0 "${THUMBS_CLSID}" 0 vt_done_${t}`,
    `  ReadRegStr $1 SHCTX "${THUMBS_KEEP}" ".${t}"`,
    '  StrCmp $1 "" 0 +3',
    `  DeleteRegKey SHCTX "${thumbKey(t)}"`,
    `  Goto vt_done_${t}`,
    `  WriteRegStr SHCTX "${thumbKey(t)}" "" "$1"`,
    `vt_done_${t}:`,
    // A type Windows did not know before: the keys made for it go too, when nothing else is in them.
    `  DeleteRegKey /ifempty SHCTX "Software\\Classes\\.${t}\\ShellEx"`,
    `  DeleteRegKey /ifempty SHCTX "Software\\Classes\\.${t}"`,
  ]),
  ...plainUninstall,
  `  DeleteRegKey SHCTX "Software\\Classes\\CLSID\\${THUMBS_CLSID}"`,
  `  DeleteRegValue SHCTX "Software\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved" "${THUMBS_CLSID}"`,
  `  DeleteRegKey SHCTX "${THUMBS_KEEP}"`,
  '  ; File Explorer may still hold the DLL: it is moved aside and goes at the next restart, so the folder can be removed.',
  `  IfFileExists "${THUMBS_DLL}" 0 vt_no_dll`,
  '  GetTempFileName $2 "$TEMP"',
  '  Delete $2',
  '  ClearErrors',
  `  Rename "${THUMBS_DLL}" $2`,
  '  IfErrors 0 +2',
  `  StrCpy $2 "${THUMBS_DLL}"`,
  '  Delete /REBOOTOK $2',
  'vt_no_dll:',
  '  Pop $2',
  '  Pop $1',
  '  Pop $0',
];

// The app's earlier name was Visai Media, under the same app ID: its installed copy is replaced, and the new one goes in a
// "Media Edit" folder beside where it was, not in a folder with the old name.
const init = [
  '!macro customInit',
  '  Push $0',
  '  StrCpy $0 $INSTDIR "" -12',
  '  StrCmp $0 "\\Visai Media" 0 +3',
  '  StrCpy $0 $INSTDIR -12',
  '  StrCpy $INSTDIR "$0\\Media Edit"',
  '  Pop $0',
  '!macroend',
];

const install = [
  '!macro customInstall',
  ...thumbsInstall,
  '  ; Windows shows the new entries at once.',
  "  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'",
  '!macroend',
];

const uninstall = [
  '!macro customUnInstall',
  ...thumbsUninstall,
  "  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'",
  '!macroend',
];

const lines = ['; Made by scripts/make-installer-nsh.mjs - do not edit by hand.', ...init, '', ...install, '', ...uninstall, ''];
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build', 'installer.nsh'), lines.join('\r\n'));
console.log(`installer.nsh: pictures for ${VIDEO_TYPES.length} video, ${SOUND_TYPES.length} sound, ${IMAGE_TYPES.length} image and PDF types; all removed on uninstall.`);
