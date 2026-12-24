// One camera angle in Multicam View: its file (opened, not imported), video element,
// audio route (volume, mute, level meter), sync offset and sync point.
import { light } from '../../lib/perf.js';
import { findSpikes } from '../../../core/sync/spikes.js';
import { kindOf } from '../../../shared/media-types.js';
import type { Envelope, MediaProbe } from '../../../shared/types.js';
import { api } from '../../api.js';
import { loadEnvelope } from '../../lib/audio-envelope.js';
import type { SoundFix } from '../../../core/audio/sound-fix.js';

/** A camera's sound fixed in the Audio tool: the fixed file, heard and exported instead of the camera's own. */
export interface CamFix { path: string; fix: SoundFix }

export const DEFAULT_FPS = 25;
const TONES = ['#2C3A47', '#3A3229', '#2E2A3D', '#27392F'];
/** Default names by position; a name the user typed stays with its camera when cameras move. */
export const ROLES = ['Wide', 'Angle 2', 'Angle 3', 'Angle 4'];
export const defaultRole = (index: number) => ROLES[index] ?? `Angle ${index + 1}`;

export type WaveStatus = 'loading' | 'ready' | 'needs-ffmpeg' | 'no-audio';

export class Camera {
  readonly video: HTMLVideoElement;
  readonly name: string;
  readonly folder: string;
  readonly tone: string;
  readonly isAudioOnly: boolean;
  label: string;
  role: string;

  probe: MediaProbe | null = null;
  duration = 0;
  size = 0;
  /** Where this camera's recording starts on the shared timeline, in seconds. */
  offset = 0;
  /** Sync point ◆ in this camera's own time (seconds), if set. */
  marker: number | null = null;
  muted = false;
  volume = 1;
  locked = false;
  rotation = 0;

  waveStatus: WaveStatus = 'loading';
  /** The camera's sound fixed in the Audio tool, or null. */
  fix: CamFix | null = null;
  private sound: HTMLAudioElement | null = null;
  private ownGate: GainNode;
  private fixGate: GainNode;
  private envelopes: { normal?: Envelope; high?: Envelope } = {};
  private spikeCache = new Map<string, number[]>();
  private gain: GainNode;
  private analyser: AnalyserNode;
  private levelBuf: Float32Array<ArrayBuffer>;

  constructor(readonly id: string, readonly path: string, index: number, ctx: AudioContext) {
    const sep = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
    this.name = path.slice(sep + 1);
    this.folder = path.slice(0, sep);
    this.label = `CAM ${index + 1}`;
    this.role = defaultRole(index);
    this.tone = TONES[index % TONES.length];
    this.isAudioOnly = kindOf(this.name) === 'audio';

    this.video = document.createElement('video');
    this.video.preload = 'auto';
    this.video.playsInline = true;
    this.video.crossOrigin = 'anonymous';
    this.video.src = api.mediaUrl(path);
    // Light mode: a heavy camera gets a small editing copy, played from the next time it is opened.
    if (light()) void api.copyWant(path).catch(() => null);

    // Whether the file plays, known from the start (QA: a "cannot play" that came before load() listened was missed,
    // and the camera stayed "loading" for ever).
    this.playable = new Promise<void>((resolve, reject) => {
      this.video.addEventListener('loadedmetadata', () => resolve(), { once: true });
      this.video.addEventListener('error', () => reject(new Error(`${this.name} cannot be played without FFmpeg conversion.`)), { once: true });
    });
    this.playable.catch(() => undefined);
    this.gain = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.levelBuf = new Float32Array(this.analyser.fftSize);
    // The camera's own sound and its fixed sound each pass a gate; only one is open.
    this.ownGate = ctx.createGain();
    this.fixGate = ctx.createGain();
    this.fixGate.gain.value = 0;
    // Meter reads before the volume so a muted camera still shows its level.
    for (const g of [this.ownGate, this.fixGate]) { g.connect(this.analyser); g.connect(this.gain); }
    this.gain.connect(ctx.destination);
    this.ctx = ctx;
    // The fixed sound follows the picture: it plays, stops and jumps with it.
    for (const ev of ['play', 'pause', 'seeked', 'ratechange', 'timeupdate']) this.video.addEventListener(ev, () => this.follow());
  }

  private readonly ctx: AudioContext;
  /** Resolves when the file's header is read, rejects when the window cannot play it. */
  private readonly playable: Promise<void>;
  /** The camera's own sound is joined to the mixer only once its file plays (QA: a file that cannot play, joined to
   * the sound, could take the window down with it). */
  private joined = false;

  /** The file the camera's sound comes from now (its fixed sound, or its own file). */
  get soundPath(): string { return this.fix?.path ?? this.path; }

  /** Uses a fixed sound (or, null, the camera's own again); its waveform is read again. */
  setFix(fix: CamFix | null): void {
    if (fix?.path === this.fix?.path) { this.fix = fix; return; }
    this.fix = fix;
    this.sound?.pause();
    this.sound = null;
    if (fix) {
      this.sound = new Audio(api.mediaUrl(fix.path));
      this.sound.crossOrigin = 'anonymous';
      this.ctx.createMediaElementSource(this.sound).connect(this.fixGate);
    }
    this.ownGate.gain.value = fix ? 0 : 1;
    this.fixGate.gain.value = fix ? 1 : 0;
    this.envelopes = {};
    this.spikeCache.clear();
    this.waveStatus = 'loading';
    this.follow();
  }

  private follow(): void {
    const s = this.sound, v = this.video;
    if (!s) return;
    s.playbackRate = v.playbackRate;
    if (Math.abs(s.currentTime - v.currentTime) > (v.paused ? 0.02 : 0.12)) s.currentTime = v.currentTime;
    if (v.paused) { if (!s.paused) s.pause(); }
    else if (s.paused) void s.play().catch(() => undefined);
  }

  /** Reads duration and header details. Resolves once the file can play. */
  async load(): Promise<void> {
    const meta = this.video.readyState >= 1 ? Promise.resolve() : this.playable;
    this.probe = await api.probe(this.path).catch(() => null);
    // The real size is needed when an editing copy plays and the quick reader does not know this format.
    if (!this.probe?.width && light()) this.probe = await api.probeFull(this.path).catch(() => null) ?? this.probe;
    // File size from a one-byte range request ("bytes 0-0/<size>"), of the original (orig=1), not an editing copy.
    const head = await fetch(((u) => `${u}${(u.includes('?') ? '&' : '?')}orig=1`)(api.mediaUrl(this.path)), { headers: { Range: 'bytes=0-0' } }).catch(() => null);
    this.size = Number(head?.headers.get('content-range')?.split('/')[1] ?? 0);
    await head?.body?.cancel();
    await meta;
    this.duration = Number.isFinite(this.video.duration) ? this.video.duration : this.probe?.durationSec ?? 0;
    if (!this.joined) { this.joined = true; this.ctx.createMediaElementSource(this.video).connect(this.ownGate); }
  }

  async loadWave(highPitch: boolean): Promise<void> {
    const key = highPitch ? 'high' : 'normal';
    if (this.envelopes[key]) return;
    this.waveStatus = 'loading';
    const r = await loadEnvelope(this.soundPath, this.name, this.size, highPitch);
    if (r.ok) {
      this.envelopes[key] = r.envelope;
      this.waveStatus = 'ready';
    } else {
      this.waveStatus = r.reason;
    }
  }

  envelope(highPitch: boolean): Envelope | undefined {
    return highPitch ? this.envelopes.high : this.envelopes.normal;
  }

  /** Sharp sounds (claps) in this camera's own time, cached per filter and sensitivity. */
  spikes(highPitch: boolean, sensitivity: number): number[] {
    const env = this.envelope(highPitch);
    if (!env) return [];
    const key = `${highPitch}:${sensitivity.toFixed(2)}`;
    let s = this.spikeCache.get(key);
    if (!s) { s = findSpikes(env.values, env.rate, sensitivity); this.spikeCache.set(key, s); }
    return s;
  }

  get fps(): number {
    return this.probe?.fps ?? DEFAULT_FPS;
  }

  get fpsKnown(): boolean {
    return !!this.probe?.fps;
  }

  get frame(): number {
    return 1 / this.fps;
  }

  /** Shared timeline time → this camera's own time. */
  local(shared: number): number {
    return shared - this.offset;
  }

  inRange(shared: number): boolean {
    const l = this.local(shared);
    return l >= 0 && l < this.duration;
  }

  setAudible(on: boolean): void {
    this.gain.gain.cancelScheduledValues(0);
    this.gain.gain.value = on ? this.volume : 0;
  }

  /** 0 … 1 loudness right now, for the level meter. */
  level(): number {
    if (this.video.paused) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let sum = 0;
    for (let i = 0; i < this.levelBuf.length; i++) sum += this.levelBuf[i] * this.levelBuf[i];
    const db = 20 * Math.log10(Math.sqrt(sum / this.levelBuf.length) || 1e-6);
    return Math.max(0, Math.min(1, (db + 60) / 60));
  }

  dispose(): void {
    this.sound?.pause();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.gain.disconnect();
    this.analyser.disconnect();
  }
}
