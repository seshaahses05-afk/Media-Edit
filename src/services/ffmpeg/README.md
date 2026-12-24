# FFmpeg service

**All** FFmpeg code in the app lives in this folder.

- FFmpeg is **never shipped** with the app. The user installs it themselves from
  the official site: https://ffmpeg.org/download.html
- The app only runs the user's `ffmpeg` / `ffprobe` **as a separate program**
  (`child_process.spawn`). No FFmpeg libraries or DLLs are linked.
- FFmpeg is **optional**. Every feature that needs it must show
  "Install FFmpeg to use this feature" instead of an error.

| File | Purpose |
|---|---|
| `detect.ts` | Finds FFmpeg: saved location → system PATH → usual install folders |
| `envelope.ts` | Reads a file's sound as a loudness envelope (waveforms, audio sync) |
| `waveform.ts` | Reads a sound file as 8 kHz mono for the Organizer's audio tile waveforms (about 200 peaks) |
| `probe.ts` | Technical details with `ffprobe` (codec, bitrate, colour, timecode, audio) |
| `edit.ts` | Video tool command lines: trim / clip / join / reframe, Fast (stream copy) or Exact (re-encode) |
| `run.ts` | Runs one export step, reports progress, stops it when asked |
| `caps.ts` | Reads what the user's FFmpeg can do (version, encoders, filters, lossless-rotation option) once when it is found |
| `needs.ts` | What each export needs, and the reason shown when the user's FFmpeg lacks it (pure; also used by the window) |
| `spectrogram.ts` | Reads a file's sound for the Audio tool (frequency view and waveform peaks) |
| `live.ts` | Live conversion for the player: formats the window cannot play, converted while playing (nothing written to disk) |
| `pcm.ts` | Reads a short piece of sound as samples (the Audio tool's sharp frequency view when zoomed in) |
| `spectral-save.ts` | Audio tool "Save as new file" with spectral edits or cut-out time: decode → own edit code → encode, streaming |
| `frames.ts` | Reads small colour frames (a few per second) for Auto Reframe's person detection |
| `cull-scan.ts` | Reads a video as small grey frames (10 per second) for the culling check |
