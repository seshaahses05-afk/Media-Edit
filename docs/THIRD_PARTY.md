# Third-party software

Media Edit's own code is under the MIT licence (`LICENSE`). The parts below are other people's, under their own licences.

Every library is listed here and in the app's **Help → About** window.

## Approved and in use

| Library | Version | License | Purpose | Shipped in app? |
|---|---|---|---|---|
| Electron | 45 | MIT — `LICENSE.electron.txt` in the app folder | App shell: window, file access, video/audio playback engine | Yes |
| Chromium and Node.js | inside Electron | BSD, MIT and others — every notice in `LICENSES.chromium.html` in the app folder | Inside Electron | Yes |
| electron-builder | 26.18.0 | MIT | Makes the Windows installer | No (build only) |
| elevate (`elevate.exe`) | from electron-builder | MIT — `licenses/elevate-LICENSE.txt` | Small Windows helper that electron-builder adds | Yes |
| NSIS, with its installer plug-ins | from electron-builder | zlib; some plug-ins LGPL | The installer program itself | Only in the installer |
| TypeScript | 7 | Apache-2.0 | Compiles our code | No (build only) |
| @types/node | 26 | MIT | Type definitions for Node.js | No (build only) |
| onnxruntime-web (Microsoft ONNX Runtime) | 1.31.1 (exact) | MIT — `licenses/onnxruntime-LICENSE.txt`, third-party notices in `licenses/onnxruntime-ThirdPartyNotices.txt` | Runs the person detector for Reframe · Auto · follow person, on the processor, in a background thread; loaded only when that mode is used. | Yes — only `dist/ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` (about 14.9 MB) |
| MediaPipe person detection model (Google; OpenCV Zoo `person_detection_mediapipe_2023mar.onnx`, SHA-256 47fd5599…a701f) | 2023mar | Apache-2.0 — `models/person_detection_mediapipe/LICENSE` (copy in `licenses/`) | Finds people (upper body and face) for Auto Reframe; detection only, never who a person is. Downloaded from huggingface.co/opencv/person_detection_mediapipe. | Yes — 12 MB |
| esbuild | 0.28.2 (exact) | MIT | Makes the app's code short for the installer. | No (build only) |

## Not used (written as our own code instead)

| Need | Our own code |
|---|---|
| MP4/MOV header reading (duration, fps, rotation, codec) | `src/core/media/mp4.ts` |
| Audio auto-sync (cross-correlation, no FFT library) | `src/core/sync/correlate.ts` |
| Clap / spike finding | `src/core/sync/spikes.ts` |
| EXIF / camera maker notes / XMP / Sony XML reading | `src/core/media/tiff-exif.ts`, `makernote-canon.ts`, `camera-meta.ts` |
| UI building, icons | `src/renderer/lib/dom.ts`, `src/renderer/icons/icons.ts` |

## Fonts

The design uses Inter and JetBrains Mono (SIL Open Font License). They are **not
bundled**; the app uses them if installed and
otherwise falls back to system fonts. The app loads nothing from the internet.

## FFmpeg

1. No FFmpeg files are shipped — not in the installer, the app folder or downloads.
   The one exception: Electron's own patent-free `ffmpeg.dll`,
   Chromium's built-in video playback part without H.264, HEVC or AAC (LGPL, notice
   in `LICENSES.chromium.html`). The app cannot start without one; it only plays
   video in the app's windows and cannot convert or export. The FFmpeg program is
   not included.
   The full playback file (the Playback pack, for MP4, MOV and phone videos) is not
   included either: the user downloads Electron's own package from Electron's page
   and Help › Playback Setup takes only that file out of it, checked against
   Electron's fingerprint.
2. The user installs FFmpeg themselves from the official site only:
   https://ffmpeg.org/download.html
3. The app runs `ffmpeg` / `ffprobe` only as a separate program. No FFmpeg
   libraries or DLLs are linked.
4. The name is always spelled "FFmpeg". The FFmpeg logo is never used.
5. The About window shows exactly:
   > Some features use FFmpeg, a separate program installed by the user. FFmpeg is
   > a trademark of Fabrice Bellard. This app is not affiliated with the FFmpeg project.
6. All FFmpeg code lives in `src/services/ffmpeg/`.
7. `npm run release-check` fails the release if any FFmpeg file is found, except
   Electron's own patent-free `ffmpeg.dll` when it is byte for byte Electron's
   original; the full, patented one also fails it.

## Names of other products

YouTube and Instagram are named only in export presets, to say what a size is for. They belong to their owners, who are
not connected with this app. No logo, icon, code or file of theirs is included.
