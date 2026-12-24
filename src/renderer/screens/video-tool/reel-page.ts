// Reel edit page: opened from Reframe's Output preview. The tool buttons are a
// column on the left with the open tool's options in a panel beside them, like Canva; the reel,
// play and the reel's time, and a timeline with a fixed playhead (plain rows) fill the rest.
// Export is the round arrow at the top right. The Reframe tool's box moves, scales and turns the picture.
// Drawing is in reel-draw.ts, the tools in reel-actions.ts, the Reframe tool in reel-frame.ts.
import { shortcut, withKey } from '../../lib/shortcuts.js';
import { saveStill } from '../../lib/still.js';
import { musicAudio, partAudio } from './reel-audio.js';
import { showContextMenu } from '../../components/context-menu.js';
import { toast } from '../../components/modal.js';
import { pixelScale } from '../../lib/perf.js';
import { LOOKS, lookSvgFilter } from '../../../core/reel/look.js';
import { animAt } from '../../../core/reel/anim.js';
import { partLength, partStart } from '../../../core/reel/reel.js';
import { fill, h } from '../../lib/dom.js';
import { icon, type IconName } from '../../icons/icons.js';
import type { Preview } from './preview.js';
import { ReelActions, type ReelCtx, type ReelHost, type ReelState } from './reel-actions.js';
import { drawPlaced, drawRows, rowItemAt, TransitionView, type MainPart } from './reel-draw.js';
import { ReelFrame } from './reel-frame.js';
import { iconRail } from '../../components/icon-rail.js';
import { EDITOR_RAIL, type VideoScreen } from './mode-rail.js';
import { animatePicture } from './anim-draw.js';
import { ReelPlayer } from './reel-player.js';
import type { ReelTool } from './reel-sheets.js';
import { pcFonts } from './reel-text.js';
import { ReelTimeline, type ReelSel } from './reel-timeline.js';
import { joinPicks, livePicks, pickKey, type Pick } from '../../../core/reel/reel-multi.js';
import { seenRows, settleRows } from '../../../core/reel/rows.js';
import type { ReelLayer } from '../../../core/reel/reel-layer.js';

export type { ReelHost, ReelState } from './reel-actions.js';

const clock = (t: number) => { const s = Math.max(0, t); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

export class ReelPage implements ReelCtx {
  readonly el = h('div', { class: 'rp hidden', role: 'dialog', 'aria-label': 'Reel edit' });
  /**
   * Bottom to top: Reframe's fill (only when rows are under the main video), those rows, the main video, and
   * the rows over it. The rows are on their own canvases: the colour look is for the video only, as in the export.
   */
  private back = h('canvas', { class: 'rp-canvas' }) as HTMLCanvasElement;
  private under = h('canvas', { class: 'rp-canvas rp-see' }) as HTMLCanvasElement;
  private pic = h('canvas', { class: 'rp-canvas rp-see', 'aria-label': 'Reel' }) as HTMLCanvasElement;
  private words = h('canvas', { class: 'rp-canvas rp-words' }) as HTMLCanvasElement;
  private stage = h('div', { class: 'rp-stage' }, this.back, this.under, this.pic, this.words);
  private svg = h('div', { class: 'rp-svg', 'aria-hidden': 'true' });
  private playBtn = h('button', { class: 'rp-play', 'aria-label': 'Play (Space)' });
  private time = h('span', { class: 'mono rp-time' });
  private sheetEl = h('div', { class: 'rp-sheet' });
  private panelTitle = h('div', { class: 'section-label rp-panel-title' });
  private panel = h('aside', { class: 'rp-panel', 'aria-label': 'Tool options' }, this.panelTitle, this.sheetEl);
  private tools = h('nav', { class: 'rp-tools', role: 'toolbar', 'aria-orientation': 'vertical', 'aria-label': 'Reel tools' });
  /** The options panel is open (clicking the open tool again closes it). */
  private panelOpen = true;
  /** Header: back to Reframe or to Cut, the title, and a part's Shape. */
  /** Back: to Reframe or Video edit — its name says which. */
  private backBtn = h('button', { class: 'btn back-btn', onClick: () => this.host.close() }, icon('back', 15), 'Back');
  private title = h('h1', null, 'Reel edit');
  private headExtra = h('div', { class: 'rp-head-extra' });

  /** The tool whose options show; choosing one (from the column, or by selecting an item) opens the panel. */
  get tool(): ReelTool { return this.openTool; }
  set tool(t: ReelTool) { this.openTool = t; this.panelOpen = true; }
  private trans = new TransitionView();
  private actions: ReelActions;
  readonly frame: ReelFrame;
  private raf = 0;
  readonly timeline: ReelTimeline;
  /** The timeline's zoom: − / + around the playhead, how far in (100% = the whole reel), Fit. */
  private zoomLabel = h('span', { class: 'mono rp-zoomval', title: 'Zoom: 100% shows the whole reel' }, '100%');
  readonly player: ReelPlayer;
  private openTool: ReelTool = 'edit';
  sel: ReelSel = null;
  /** Several parts and items picked together; empty when one or none is. */
  picks: Pick[] = [];
  fonts: string[] = ['Segoe UI'];

  constructor(readonly host: ReelHost, private readonly preview: Preview) {
    this.player = new ReelPlayer(preview, () => this.host.reel(), () => this.draw(), (src, speed, playing, next) => this.host.seq(src, speed, playing, next));
    this.player.pictureAt = () => this.host.pictureTime();
    this.actions = new ReelActions(this);
    this.frame = new ReelFrame(this, this.stage, this.words, preview);
    this.timeline = new ReelTimeline({
      scrub: (t) => { this.player.seek(t); this.renderTime(); },
      select: (sel) => this.select(sel),
      drag: (sel, edge, dt, done, row) => this.actions.dragged(sel, edge, dt, done, row),
      pick: (picks, add) => this.pickMany(picks, add),
      dragPicked: (dt, done) => this.actions.draggedPicked(dt, done),
      moveMain: (row) => this.actions.moveMain(row),
      partToRow: (id, row) => this.actions.partToRow(id, row),
      lanes: (pps) => this.host.lanes(pps),
      // Right-click: a part's or a music clip's Edit audio and Clean voice.
      menu: (sel, e) => {
        this.select(sel);
        const m = sel.kind === 'music' ? this.st().music.find((x) => x.id === sel.id) : undefined;
        if (sel.kind !== 'part' && !m) return;
        showContextMenu(e, [
          { label: 'Edit audio…', run: () => void (m ? musicAudio(this, m, false) : partAudio(this, false)) },
          { label: 'Clean voice', run: () => void (m ? musicAudio(this, m, true) : partAudio(this, true)) },
        ]);
      },
    });
    this.timeline.onZoom = () => { this.zoomLabel.textContent = `${Math.round(this.timeline.zoomLevel() * 100)}%`; };
    this.playBtn.onclick = () => this.togglePlay();
    this.el.append(
      h('header', { class: 'rp-head' },
        this.backBtn,
        this.title,
        this.headExtra,
        h('span', { class: 'spacer' }),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onClick: () => this.host.undoRedo('undo') }, icon('undo', 15)),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Redo', title: 'Redo (Ctrl+Y)', onClick: () => this.host.undoRedo('redo') }, icon('redo', 15)),
        h('button', { class: 'rp-go', 'aria-label': 'Export', title: 'Export', onClick: () => { this.tool = 'export'; this.render(); } }, icon('forward', 20, { stroke: 2.4 }))),
      h('div', { class: 'rp-body' }, this.tools, this.panel,
        h('div', { class: 'rp-main' }, this.stage, h('div', { class: 'rp-transport' }, this.playBtn, this.time,
          h('button', { class: 'vt-tbtn rp-still', 'aria-label': 'Snapshot — save this frame as a picture', title: 'Snapshot — save this frame as a picture', onClick: () => void this.takeStill() }, icon('snapshot', 17)),
          // Edit audio: the part at the playhead (or the selected one) in the Audio tool; Done comes back here.
          h('button', { class: 'vt-tbtn', 'aria-label': 'Edit audio — the part’s sound, in the Audio tool', title: 'Edit audio — the part’s sound, in the Audio tool', onClick: () => void partAudio(this, false) }, icon('wave', 17)),
          h('div', { class: 'rp-zoom', role: 'group', 'aria-label': 'Timeline zoom' },
            h('button', { class: 'tl-zoom', 'aria-label': 'Zoom out timeline', title: withKey('Zoom out', 'reel.zoomOut'), onClick: () => this.timeline.zoomBy(-1) }, '−'),
            this.zoomLabel,
            h('button', { class: 'tl-zoom', 'aria-label': 'Zoom in timeline', title: withKey('Zoom in', 'reel.zoomIn'), onClick: () => this.timeline.zoomBy(1) }, '+'),
            h('button', { class: 'btn sm rp-fit', title: withKey('The whole reel in view', 'reel.zoomFit'), onClick: () => this.timeline.fit() }, 'Fit'))),
          this.timeline.el),
        // The Video tool's rail: Reel edit is open; Cut or Reframe goes there.
        iconRail<VideoScreen>('Video tool', EDITOR_RAIL, (id) => id === 'reel', (id) => { if (id === 'cut') this.host.switchTo(id); })),
      this.svg);
    new ResizeObserver(() => this.layout()).observe(this.stage);
    this.words.addEventListener('mousedown', (e) => this.grabOverlay(e));
    this.words.addEventListener('contextmenu', (e) => this.frame.menu(e));
    void pcFonts().then((f) => { this.fonts = f; });
  }

  get isOpen(): boolean { return !this.el.classList.contains('hidden'); }

  private thumbTimer = 0;
  /** More of the video's small pictures are ready: the timeline shows them (a few times a second at most). */
  thumbsChanged(): void {
    if (!this.isOpen || this.thumbTimer) return;
    this.thumbTimer = window.setTimeout(() => { this.thumbTimer = 0; if (this.isOpen) this.timeline.setThumbs(this.host.thumbs()); }, 250);
  }

  open(): void {
    this.el.classList.remove('hidden');
    this.renderHeading();
    this.preview.video.pause();
    const parts = this.st().parts;
    this.sel = parts[0] ? { kind: 'part', id: parts[0].id } : null;
    this.player.seek(0);
    this.layout();
    this.timeline.fit();
    this.render();
    cancelAnimationFrame(this.raf);
    const loop = () => { if (!this.isOpen) return; this.player.tick(); this.draw(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  /** The back button's words, the title and the header's extra controls, from the host. */
  renderHeading(): void {
    const hd = this.host.heading();
    this.backBtn.title = withKey(hd.back, 'reel.close');
    this.backBtn.setAttribute('aria-label', hd.back);
    this.title.textContent = hd.title;
    fill(this.headExtra, hd.extra);
  }

  /** The picture's shape changed (a part's Shape): size the stage again. */
  reshape(): void { this.layout(); this.renderHeading(); }

  close(): void {
    this.player.stop();
    this.el.classList.add('hidden');
    cancelAnimationFrame(this.raf);
  }

  st(): ReelState { return this.host.reel(); }

  /** A change; every Undo step also makes the rows right (new items get a row, no row is left empty). */
  set(change: Partial<ReelState>, record = true): void {
    const next = { ...this.st(), ...change };
    this.host.setReel(record ? { ...next, ...settleRows(next) } : next, record);
    this.render();
  }

  /**
   * A box or Shift / Ctrl+click: these picked (added to the ones before with `add`); the first one's tool opens.
   * One left is an ordinary selection.
   */
  private pickMany(picks: Pick[], add: boolean): void {
    const before = this.picks.length ? this.picks : this.sel && this.sel.kind !== 'trans' ? [{ kind: this.sel.kind, id: this.sel.id }] : [];
    const all = joinPicks(add ? before : [], picks);
    this.select(all[0] ? { ...all[0] } : null);
    this.picks = all.length > 1 ? all : [];
    if (all.length > 1) toast(`${all.length} picked.`, 2200);
    this.render();
  }

  /** A layer's tool: Image for a photo, Layer for a video. */
  private layerTool(id: number): ReelTool {
    return this.st().layers.find((x) => x.id === id)?.image ? 'image' : 'layer';
  }

  /** Selecting an item on the timeline opens its tool (music → Add audio, text → Text, …). */
  private select(sel: ReelSel): void {
    this.sel = sel;
    this.picks = [];
    const tools: Record<string, ReelTool> = { music: 'audio', text: 'text', sticker: 'sticker', trans: 'trans', layer: 'layer' };
    // A photo layer opens the Image tool; a video layer its Layer settings.
    if (sel?.kind === 'layer') this.tool = this.layerTool(sel.id);
    else if (sel && tools[sel.kind]) this.tool = tools[sel.kind];
    else if (sel?.kind === 'part' && ['audio', 'text', 'sticker', 'trans', 'layer', 'image'].includes(this.tool)) this.tool = 'edit';
    this.render();
  }

  // ---------- playing and drawing ----------

  private togglePlay(): void {
    if (this.player.playing) this.player.pause(); else this.player.play();
    this.renderPlay();
  }

  /** The main video (the part at the playhead) on `c`: all of it, or only its fill or its picture. */
  private drawMain(c: HTMLCanvasElement, what: MainPart): void {
    const cur = this.player.current(), ctx = c.getContext('2d')!;
    if (!cur) { ctx.fillStyle = '#000'; if (what === 'picture') ctx.clearRect(0, 0, c.width, c.height); else ctx.fillRect(0, 0, c.width, c.height); }
    else if (!cur.part.src) this.preview.drawFrame(c, what);
    else {
      const rf = this.preview.reframePlace()?.rf;
      drawPlaced(ctx, cur.media!, c.width, c.height, cur.part.place, { fill: rf?.fill ?? 'crop', color: rf?.color ?? '#000000' }, what);
    }
  }

  private layerMedia = (l: ReelLayer) => this.player.layerMedia(l);

  /**
   * The picture at the playhead on four canvases, bottom to top: Reframe's fill (with rows under the video), those rows,
   * the video, the rows over it. `live`: the page's own (transitions mixed, the selection marked).
   */
  private paint(c: { back: HTMLCanvasElement; under: HTMLCanvasElement; pic: HTMLCanvasElement; words: HTMLCanvasElement }, live: boolean): void {
    const cur = this.player.current(), s = this.st(), t = this.player.t;
    const { under, over } = seenRows(s, t, t + 1e-3);
    // With rows under the main video, its fill goes to the bottom and its picture has see-through around it.
    const split = under.length > 0;
    if (split) this.drawMain(c.back, 'fill'); else c.back.getContext('2d')!.clearRect(0, 0, c.back.width, c.back.height);
    this.drawMain(c.pic, split ? 'picture' : 'all');
    // The part's way in or out, before the transition mixes it with the part before.
    if (cur) animatePicture(c.pic, animAt(cur.part, t - partStart(s.parts, s.parts.indexOf(cur.part)), partLength(cur.part)), split);
    if (live) this.trans.draw(c.pic, s.parts, t, split);
    drawRows(c.under, s, under, t, live ? this.sel : null, this.layerMedia);
    drawRows(c.words, s, over, t, live ? this.sel : null, this.layerMedia);
  }

  /** Snapshot: the reel's frame at its full size, as the export makes it (the look on the video, not the rows). */
  private async takeStill(): Promise<void> {
    const out = this.preview.outputSize() ?? { w: 1080, h: 1920 };
    const make = () => { const c = document.createElement('canvas'); c.width = out.w; c.height = out.h; return c; };
    const layers = { back: make(), under: make(), pic: make(), words: make() }, all = make(), g = all.getContext('2d')!;
    this.paint(layers, false);
    g.fillStyle = '#000'; g.fillRect(0, 0, out.w, out.h);
    for (const [c, look] of [[layers.back, true], [layers.under, false], [layers.pic, true], [layers.words, false]] as const) {
      g.filter = look ? 'url(#reel-look)' : 'none';
      g.drawImage(c, 0, 0);
    }
    g.filter = 'none';
    await saveStill(all, this.host.source(), this.player.t, 1 / Math.max(1e-3, this.host.frame()));
  }

  private draw(): void {
    this.paint({ back: this.back, under: this.under, pic: this.pic, words: this.words }, true);
    this.frame.refresh();
    this.renderTime();
    if (!this.player.playing && this.playBtn.dataset.state === 'pause') this.renderPlay();
  }

  private renderTime(): void {
    this.time.replaceChildren(clock(this.player.t), h('span', { class: 'muted' }, ` / ${clock(this.player.length)}`));
    this.timeline.setTime(this.player.t);
  }

  private renderPlay(): void {
    const playing = this.player.playing;
    this.playBtn.dataset.state = playing ? 'pause' : 'play';
    fill(this.playBtn, icon(playing ? 'pause' : 'play', 18));
    this.playBtn.setAttribute('aria-label', playing ? 'Pause (Space)' : 'Play (Space)');
  }

  /** The picture as large as fits, in the reel's shape; both layers the same size. */
  private layout(): void {
    const out = this.preview.outputSize() ?? { w: 1080, h: 1920 };
    const bw = this.stage.clientWidth, bh = this.stage.clientHeight;
    if (!bw || !bh) return;
    const k = Math.min(bw / out.w, bh / out.h);
    const cw = Math.max(40, Math.floor(out.w * k)), ch = Math.max(40, Math.floor(out.h * k));
    // Light mode: normal sharpness, a quarter of the drawing work.
    const scale = pixelScale();
    for (const c of [this.back, this.under, this.pic, this.words]) {
      Object.assign(c.style, { width: `${cw}px`, height: `${ch}px` });
      const pw = Math.round(cw * scale), ph = Math.round(ch * scale);
      // Setting a canvas size clears it: only when it really changes, then draw again at once.
      if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    }
    this.draw();
  }

  render(): void {
    const s = this.st();
    this.svg.innerHTML = `<svg width="0" height="0" style="position:absolute">${lookSvgFilter('reel-look', s.look)}${LOOKS.map(([k]) => lookSvgFilter(`reel-look-${k}`, { ...s.look, preset: k })).join('')}</svg>`;
    this.pic.style.filter = this.back.style.filter = 'url(#reel-look)';
    // The options first: the Transition panel may choose the join to show, which the timeline then marks.
    const options = this.panelOpen ? this.actions.sheet(s) : null;
    // Picks end when something else was selected.
    this.picks = livePicks(this.picks, this.sel);
    this.timeline.render({ ...s, sel: this.sel, picks: new Set(this.picks.map(pickKey)), thumbs: this.host.thumbs(), duration: this.host.duration() });
    const list: Array<[ReelTool, IconName, string]> = [['edit', 'scissors', 'Edit'], ['clips', 'plus', 'Add clips'], ['audio', 'audio', 'Audio'], ['text', 'notes', 'Text'],
      ['sticker', 'star', 'Sticker'], ['image', 'image', 'Image'], ['trans', 'transition', 'Transition'], ['anim', 'animation', 'Animation'], ['filter', 'look', 'Filter'], ['speed', 'speed', 'Speed'], ['cover', 'snapshot', 'Cover'], ['video', 'layers', 'Tracks'], ['export', 'upload', 'Export']];
    fill(this.tools, list.map(([id, glyph, text]) => h('button', {
      class: 'rp-tool', 'aria-pressed': String(this.panelOpen && this.tool === id), title: text,
      onClick: () => { const close = this.panelOpen && this.tool === id; this.tool = id; this.panelOpen = !close; this.render(); },
    }, icon(glyph, 22), h('span', null, text))));
    this.panel.classList.toggle('hidden', !this.panelOpen);
    // Reframe has no button here: clicking the picture still opens its box and settings.
    this.panelTitle.textContent = list.find(([id]) => id === this.tool)?.[2] ?? ({ reframe: 'Reframe', layer: 'Layer' } as Record<string, string>)[this.tool] ?? '';
    fill(this.sheetEl, options);
    this.renderPlay();
    this.draw();
  }

  /** A small picture of the current frame (look buttons, cover). */
  snapshot(): string {
    const c = document.createElement('canvas');
    c.width = 72; c.height = 128;
    return this.preview.drawFrame(c) ? c.toDataURL('image/jpeg', 0.7) : '';
  }

  /**
   * A click on the picture: the top thing under the mouse (rows over the main video, then — outside its picture —
   * those under it) is selected and dragged; else Advanced's layers; else the picture itself: Reframe's box.
   */
  private grabOverlay(e: MouseEvent): void {
    if (e.button !== 0) return;
    const s = this.st(), t = this.player.t, { under, over } = seenRows(s, t, t + 1e-3);
    const at = (list: typeof over) => rowItemAt(this.words, s, list, t, e.clientX, e.clientY, this.layerMedia);
    const hit = at(over) ?? (this.frame.onPicture(e.clientX, e.clientY) ? null : at(under));
    if (!hit && this.host.grabLayer(e, this.words)) return;
    if (!hit) { if (this.tool !== 'reframe') { this.tool = 'reframe'; this.render(); } return; }
    e.preventDefault();
    this.sel = { kind: hit.kind, id: hit.id };
    if (hit.kind === 'layer') { this.tool = this.layerTool(hit.id); this.render(); this.frame.grab(e); return; }
    const item = hit.kind === 'text' ? s.texts.find((x) => x.id === hit.id) : s.stickers.find((x) => x.id === hit.id);
    if (!item || (hit.kind !== 'text' && hit.kind !== 'sticker')) return;
    this.tool = hit.kind;
    this.render();
    const r = this.words.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, start = { x: item.x, y: item.y };
    let last = start;
    const put = (record: boolean) => {
      const place = <T extends { id: number }>(list: T[]) => list.map((x) => (x.id === hit.id ? { ...x, ...last } : x));
      if (hit.kind === 'text') this.set({ texts: place(this.st().texts) }, record);
      else this.set({ stickers: place(this.st().stickers) }, record);
    };
    const move = (m: MouseEvent) => {
      last = { x: Math.max(0, Math.min(100, start.x + ((m.clientX - x0) / r.width) * 100)), y: Math.max(0, Math.min(100, start.y + ((m.clientY - y0) / r.height) * 100)) };
      put(false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      put(true);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** Keys while the page is open (Help › Keyboard shortcuts); true when used. */
  onKey(e: KeyboardEvent): boolean {
    if ((e.target as HTMLElement | null)?.closest?.('textarea, input, select')) return false;
    const id = shortcut('reel', e), f = 1 / 25;
    const by = (n: number) => this.player.seek(this.player.t + n * f);
    if (id === 'reel.play') this.togglePlay();
    else if (id === 'reel.close') this.host.close();
    else if (id === 'reel.split') this.actions.split();
    else if (id === 'reel.trimStart') this.actions.trimToPlayhead('start');
    else if (id === 'reel.trimEnd') this.actions.trimToPlayhead('end');
    else if (id === 'reel.prevEdit' || id === 'reel.nextEdit') this.actions.jumpEdit(id === 'reel.nextEdit' ? 1 : -1);
    else if (id === 'reel.delete') this.actions.removeSelected();
    else if (id === 'reel.frameBack') by(-1);
    else if (id === 'reel.frameFwd') by(1);
    else if (id === 'reel.fiveBack') by(-5);
    else if (id === 'reel.fiveFwd') by(5);
    else if (id === 'reel.home') this.player.seek(0);
    else if (id === 'reel.end') this.player.seek(this.player.length);
    else if (id === 'reel.zoomIn') this.timeline.zoomBy(1);
    else if (id === 'reel.zoomOut') this.timeline.zoomBy(-1);
    else if (id === 'reel.zoomFit') this.timeline.fit();
    else return false;
    this.renderTime();
    e.preventDefault();
    return true;
  }
}
