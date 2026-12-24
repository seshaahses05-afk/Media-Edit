// The outside parts shipped with the app, shown in Help › About: their copyright and licence, as those licences ask.
// Kept in step with docs/THIRD_PARTY.md; the licence texts are in licenses/.

export const FFMPEG_NOTICE = 'Some features use FFmpeg, a separate program installed by the user. ' +
  'FFmpeg is a trademark of Fabrice Bellard. This app is not affiliated with the FFmpeg project.';

/** Name, licence, what it does here, copyright. */
export const CREDITS: Array<{ name: string; licence: string; use: string; copyright: string }> = [
  { name: 'Electron 45', licence: 'MIT', use: 'Windows, file access and playback', copyright: '© Electron contributors; © 2013–2020 GitHub Inc.' },
  { name: 'Chromium and Node.js', licence: 'BSD, MIT and others', use: 'Inside Electron. Includes a video playback part (ffmpeg.dll, LGPL) without H.264, HEVC or AAC', copyright: '© The Chromium Authors; © Node.js contributors. Every notice: LICENSES.chromium.html in the app folder' },
  { name: 'ONNX Runtime Web 1.31.1', licence: 'MIT', use: 'Runs the person detector for Reframe · Auto · follow person', copyright: '© Microsoft Corporation' },
  { name: 'MediaPipe person detection model', licence: 'Apache-2.0', use: 'Finds where people are for Auto Reframe (never who they are)', copyright: '© Google LLC (MediaPipe), from the OpenCV Zoo' },
  { name: 'elevate', licence: 'MIT', use: 'Small Windows helper that the installer adds', copyright: '© 2007 Johannes Passing' },
];
