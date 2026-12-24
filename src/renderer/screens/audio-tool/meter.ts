// Levels meter (−60 … 0 dB) for the Audio tool: live left / right level while playing, with peak hold.
// Uses the window's own audio engine (Web Audio); the sound itself still plays normally, through a
// gain step the Audio tool uses to let you hear fades before saving them.
import { h } from '../../lib/dom.js';

const MIN_DB = -60;
const HOLD_MS = 1500;

export class LevelsMeter {
  readonly el: HTMLElement;
  private bars: HTMLElement[] = [h('span', { class: 'lm-fill' }), h('span', { class: 'lm-fill' })];
  private holds: HTMLElement[] = [h('span', { class: 'lm-hold' }), h('span', { class: 'lm-hold' })];
  private ctx: AudioContext | null = null;
  private analysers: AnalyserNode[] = [];
  private gainNode: GainNode | null = null;
  private gain = 1;
  /** Mutes the file's own sound while edited sound plays from memory instead (spectral edits preview). */
  private mediaGain: GainNode | null = null;
  private bufSource: AudioBufferSourceNode | null = null;
  private bufFor: Float32Array[] | null = null;
  private buffer: AudioBuffer | null = null;
  private buf = new Float32Array(2048);
  private peak = [MIN_DB, MIN_DB];
  private peakAt = [0, 0];
  private raf = 0;

  constructor(private readonly media: HTMLMediaElement) {
    const scale = h('div', { class: 'lm-scale mono', 'aria-hidden': 'true' },
      Array.from({ length: 21 }, (_x, i) => MIN_DB + i * 3).map((db) => h('span', { style: { left: `${((db - MIN_DB) / -MIN_DB) * 100}%` } }, db === 0 ? '0' : String(db))));
    this.el = h('section', { class: 'lm', 'aria-label': 'Levels' },
      h('div', { class: 'section-label' }, 'Levels'),
      h('div', { class: 'lm-rows' }, [0, 1].map((c) => h('div', { class: 'lm-row' }, h('span', { class: 'lm-ch mono' }, c ? 'R' : 'L'),
        h('div', { class: 'lm-track' }, this.bars[c], this.holds[c])))),
      h('div', { class: 'lm-scalebox' }, scale));
    media.addEventListener('play', () => this.start());
    media.addEventListener('pause', () => this.stop());
    media.addEventListener('ended', () => this.stop());
  }

  private ensureGraph(): void {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaElementSource(this.media);
    const split = this.ctx.createChannelSplitter(2);
    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = this.gain;
    this.mediaGain = this.ctx.createGain();
    src.connect(this.mediaGain);
    this.mediaGain.connect(this.gainNode);
    this.gainNode.connect(this.ctx.destination);
    this.gainNode.connect(split);
    this.analysers = [0, 1].map((c) => {
      const a = this.ctx!.createAnalyser();
      a.fftSize = 2048;
      split.connect(a, c);
      return a;
    });
  }

  /** Playback level, 0–1 (fades). */
  setGain(g: number): void {
    const v = Math.max(0, Math.min(1, Number.isFinite(g) ? g : 1));
    if (Math.abs(v - this.gain) < 1e-4) return;
    this.gain = v;
    if (this.gainNode && this.ctx) this.gainNode.gain.setTargetAtTime(v, this.ctx.currentTime, 0.005);
  }

  /**
   * Plays these samples (the edited sound) from `offset` seconds instead of the file's own sound, which keeps
   * running silently so the playhead and time stay as they are.
   */
  playBuffer(channels: Float32Array[], sampleRate: number, offset: number): void {
    try { this.ensureGraph(); } catch { return; }
    const ctx = this.ctx!;
    void ctx.resume();
    this.stopBuffer();
    if (this.bufFor !== channels || !this.buffer) {
      this.buffer = ctx.createBuffer(channels.length, channels[0].length, sampleRate);
      channels.forEach((c, i) => this.buffer!.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      this.bufFor = channels;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gainNode!);
    src.start(0, Math.max(0, offset));
    this.bufSource = src;
    this.mediaGain!.gain.value = 0;
  }

  /** Back to the file's own sound. */
  stopBuffer(): void {
    if (this.bufSource) { try { this.bufSource.stop(); } catch { /* already stopped */ } this.bufSource.disconnect(); this.bufSource = null; }
    if (this.mediaGain) this.mediaGain.gain.value = 1;
  }

  get playingBuffer(): boolean {
    return !!this.bufSource;
  }

  private start(): void {
    try { this.ensureGraph(); void this.ctx?.resume(); } catch { return; }
    cancelAnimationFrame(this.raf);
    const tick = () => { this.draw(); this.raf = requestAnimationFrame(tick); };
    tick();
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.peak = [MIN_DB, MIN_DB];
    for (let c = 0; c < 2; c++) { this.bars[c].style.width = '0%'; this.holds[c].style.left = '0%'; }
  }

  private draw(): void {
    const now = performance.now();
    this.analysers.forEach((a, c) => {
      a.getFloatTimeDomainData(this.buf);
      let m = 0;
      for (let i = 0; i < this.buf.length; i++) { const v = Math.abs(this.buf[i]); if (v > m) m = v; }
      const db = m > 0 ? Math.max(MIN_DB, 20 * Math.log10(m)) : MIN_DB;
      const pct = ((db - MIN_DB) / -MIN_DB) * 100;
      this.bars[c].style.width = `${pct}%`;
      if (db >= this.peak[c] || now - this.peakAt[c] > HOLD_MS) { this.peak[c] = db; this.peakAt[c] = now; }
      this.holds[c].style.left = `${((this.peak[c] - MIN_DB) / -MIN_DB) * 100}%`;
      this.holds[c].classList.toggle('clip', this.peak[c] > -0.5);
    });
  }
}
