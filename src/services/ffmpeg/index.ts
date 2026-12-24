// Public entry point of the FFmpeg service. Other code imports only from here.
export { detectFfmpeg, checkFfmpegAt } from './detect.js';
export { ffmpegEnvelope } from './envelope.js';
export { ffmpegPeaks } from './waveform.js';
export { ffprobeTech } from './probe.js';
export { audioEncoderFor, audioFadeFilter, buildEditPlan, describeOutput, isExact, outputExt, wantsFaststart, type EditPlan, type SourceInfo } from './edit.js';
export { runSpectralSave } from './spectral-save.js';
export { runFfmpeg } from './run.js';
export { ffmpegAudioAnalysis } from './spectrogram.js';
export { ffmpegPcm, ffmpegSyncPcm } from './pcm.js';
export { ffmpegLiveStream, type LiveAudio } from './live.js';
export { majorVersion, parseEncoders, parseFilters, readCaps } from './caps.js';
export { exportNeeds, unsupportedReason } from './needs.js';
export { ffmpegCullScan, hasVidstab, PgmReader, PnmReader, type CullScanResult } from './cull-scan.js';
export { ffmpegRgbFrames } from './frames.js';
