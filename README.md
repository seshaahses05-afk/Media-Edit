# Media Edit

A free Windows desktop app for people who work with video: browse and organise your media, cut, reframe for Reels, clean up sound, and export.

**A product by VISAI Studio** · [visaistudio.com](https://visaistudio.com) · support@visaistudio.com

Media Edit works on your computer only. No account, no tracking, no uploads.

## What it does

- **Gallery** – folders and files as in File Explorer, with thumbnails, hover play, search, filters, sorting, stars,
  labels, tags, notes and camera details. Double-click opens a file in your usual Windows program.
- **Culling** – keep or reject clips, and find blurry, shaky, dark or frozen parts.
- **Video edit and Reel edit** – a timeline with video, sound, text and stickers; cut, speed, split screen, scene
  detection, captions, and Auto Reframe that follows a person.
- **Audio tool** – waveform and spectral views, fades, spectral repair and noise reduction.
- **Multicam** – up to six cameras side by side, synced by sound.
- **Export** – a queue with many formats.

Your original files are never changed: every export is a new file.

## Run it from the source

You need Windows 10 or 11 and [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm start
```

| Command | What it does |
|---|---|
| `npm start` | Build and open the app |
| `npm run typecheck` | Check the types only |
| `npm test` | Build and run the unit tests |
| `npm run dist:win` | Make the Windows installer (also needs Microsoft's C++ Build Tools) |

## FFmpeg

Some features use [FFmpeg](https://ffmpeg.org/download.html), a separate program you install yourself. It is not
included here and the app does not download it. In the app, **Help › FFmpeg Setup…** shows whether it was found.
FFmpeg is a trademark of Fabrice Bellard. This app is not affiliated with the FFmpeg project.

Captions use a Whisper speech model that you download yourself; it is not included either.

## Outside parts and their licences

Everything from other people that this app uses is listed in [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md), with the
licence texts in [`licenses/`](licenses). The icons and graphics are drawn for this app and no fonts are included.

Product names such as YouTube and Instagram appear only to say what a size or format is for. They belong to their
owners, who are not connected with this app.

## Licence

Media Edit is open source under the [MIT licence](LICENSE): use, copy, change, share or sell it, and keep the copyright
line and the licence text with every copy. The licence covers the software; please do not use the VISAI Studio name or
the Media Edit logo to suggest that we made or approved a changed version.

© 2026 VISAI Studio.
