// User interface entry point: creates the screens and switches between them.
import { initHoverSound } from './lib/hover-sound.js';
import { refreshPerf } from './lib/perf.js';
import { initExports } from './lib/export-queue.js';
import { refreshFfmpeg } from './lib/ffmpeg-state.js';
import { offerPlaybackSetup } from './screens/settings/playback-setup.js';
import { installRangeFill } from './lib/range-fill.js';
import { watchTitleBar } from './lib/title-bar.js';
import { initCull } from './lib/cull-state.js';
import { initShortcuts } from './lib/shortcuts.js';
import { watchActivity } from './lib/activity.js';
import { Multicam } from './screens/multicam/multicam.js';
import { Organizer } from './screens/organizer/organizer.js';
import { VideoTool } from './screens/video-tool/video-tool.js';
import { AudioTool } from './screens/audio-tool/audio-tool.js';

const root = document.getElementById('app')!;

const organizer: Organizer = new Organizer({
  // Selected clips replace the cameras; with nothing selected the last session is shown.
  openMulticam: (paths) => { show('multicam'); if (paths.length) void multicam.replacePaths(paths); },
  // Every video opens in the phone-style editor; its Advanced icon opens Cut and Reframe.
  openVideoTool: (path, size, screen, project) => { show('videoTool'); void (project && project.length > 1 ? videoTool.openClean(project) : videoTool.open(path, 0, size)).then(() => { return screen === 'advanced' ? videoTool.openAdvanced(path) : videoTool.openReelEdit(path); }); },
  sendToTrim: (path, size, ranges) => { show('videoTool'); void videoTool.openWithParts(path, size, ranges); },
  openAudioTool: (path, size) => { show('audioTool'); void audioTool.open(path, size); },
  project: (action, path) => { show('videoTool'); void (action === 'new' ? videoTool.projects.newProject() : videoTool.projects.open(path)); },
});
const multicam: Multicam = new Multicam({
  backToOrganizer: () => show('organizer'), organizerSelection: () => organizer.mediaSelection(),
  editAudio: (f) => { show('audioTool'); void audioTool.openFor({ ...f, done: (r) => { show('multicam'); f.done(r); } }); },
});
const videoTool: VideoTool = new VideoTool({
  backToOrganizer: () => show('organizer'),
  // Edit audio: the Audio tool fixes the clip's sound, then Done / Cancel come back to the editor.
  editAudio: (f) => { show('audioTool'); void audioTool.openFor({ ...f, done: (r) => { show('videoTool'); f.done(r); } }); },
});
const audioTool: AudioTool = new AudioTool({ backToOrganizer: () => show('organizer') });

type ScreenName = 'organizer' | 'multicam' | 'videoTool' | 'audioTool';
function show(screen: ScreenName): void {
  organizer.active = screen === 'organizer';
  multicam.setActive(screen === 'multicam');
  videoTool.setActive(screen === 'videoTool');
  audioTool.setActive(screen === 'audioTool');
  organizer.el.classList.toggle('hidden', screen !== 'organizer');
  multicam.el.classList.toggle('hidden', screen !== 'multicam');
  videoTool.el.classList.toggle('hidden', screen !== 'videoTool');
  audioTool.el.classList.toggle('hidden', screen !== 'audioTool');
}

// An Untitled project the app closed on before it was saved is offered back.
void videoTool.projects.offerUntitled(() => show('videoTool'));

installRangeFill();
// One title bar: the top rows become the title bar when Windows' buttons are over the page.
watchTitleBar();
root.append(organizer.el, multicam.el, videoTool.el, audioTool.el);
show('organizer');
void refreshFfmpeg();
void refreshPerf();
void initExports();
void initCull();
void initShortcuts();
watchActivity();
void initHoverSound();
void organizer.init();
// The Playback pack: offered once when MP4 and phone videos cannot play properly yet.
setTimeout(() => void offerPlaybackSetup(), 1500);

// Developer checks only (VO_CAPTURE runs): lets the check script reach the screens.
if ((window as unknown as { voDev?: boolean }).voDev) (window as unknown as Record<string, unknown>).__vo = { organizer, multicam, videoTool, audioTool, show };
