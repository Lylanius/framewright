/**
 * Plays looped audio clips (background music) in the editor's preview.
 *
 * An ordinary audio clip is played by a browser <audio> element, which can pause for a moment each
 * time it reaches the end of the file. Music has to repeat without a gap, so looped clips are played
 * here instead: the tune is decoded once and handed to Web Audio, which repeats it sample-perfectly.
 * The volume (including the dips under cries and voice-overs, and the fade-out) follows the clip's
 * own volume curve, exactly like every other sound.
 */
import { isSeamlessLoop } from '../core/music';
import { clipEnd } from '../core/timeline';
import type { Project } from '../core/types';
import { clipGain } from './audio';
import { getData } from './media';
import { isRemote } from './mediaSource';

interface Voice { src: AudioBufferSourceNode; gain: GainNode; mediaId: string; ctxStart: number; phase0: number; speed: number; length: number }

/** If the tune drifts further than this from where the clock says it should be, jump it back. */
const MAX_DRIFT = 0.12;
const SEAM_FADE = 0.004;

export class MusicBed {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private buffers = new Map<string, AudioBuffer | 'loading' | 'failed'>();
  private voices = new Map<string, Voice>();

  attach(ctx: AudioContext, out: AudioNode): void {
    this.ctx = ctx;
    this.out = out;
    // A new audio context can't use buffers made by the old one's rate settings reliably: start afresh.
    this.stop();
    this.buffers.clear();
  }

  /** Whether any looped clip is currently sounding (used by tests). */
  get active(): number { return this.voices.size; }

  /** Call every frame while playing: start, steer and stop the looping tunes so they follow the timeline time `t`. */
  sync(project: Project, t: number): void {
    const ctx = this.ctx, out = this.out;
    if (!ctx || !out) return;
    const live = new Set<string>();
    for (const track of project.tracks) {
      if (track.kind !== 'audio' || track.muted) continue;
      for (const clip of track.clips) {
        if (!clip.loop || clip.muted || !clip.mediaId || t < clip.start || t >= clipEnd(clip)) continue;
        const buf = this.buffer(project, clip.mediaId);
        if (!buf) continue; // still decoding: it joins in as soon as it's ready
        live.add(clip.id);
        const local = t - clip.start;
        const want = (((clip.sourceIn + local * clip.speed) % buf.duration) + buf.duration) % buf.duration;
        let v = this.voices.get(clip.id);
        if (v && v.mediaId !== clip.mediaId) { this.drop(clip.id); v = undefined; }
        if (v) {
          const played = (v.phase0 + (ctx.currentTime - v.ctxStart) * v.speed) % v.length;
          let diff = Math.abs(played - want);
          diff = Math.min(diff, v.length - diff);
          if (diff > MAX_DRIFT * v.speed) { this.drop(clip.id); v = undefined; }
        }
        if (!v) v = this.start(clip.id, clip.mediaId, buf, want, clip.speed, out);
        v.gain.gain.setTargetAtTime(clipGain(clip, local), ctx.currentTime, 0.01);
      }
    }
    for (const id of [...this.voices.keys()]) if (!live.has(id)) this.drop(id);
  }

  /** Silence everything (paused, seeked, stopped). */
  stop(): void {
    for (const id of [...this.voices.keys()]) this.drop(id);
  }

  private start(id: string, mediaId: string, buf: AudioBuffer, phase: number, speed: number, out: AudioNode): Voice {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = speed;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(out);
    src.start(0, phase);
    const v: Voice = { src, gain, mediaId, ctxStart: ctx.currentTime, phase0: phase, speed, length: buf.duration };
    this.voices.set(id, v);
    return v;
  }

  private drop(id: string): void {
    const v = this.voices.get(id);
    if (!v) return;
    try { v.src.stop(); } catch { /* already stopped */ }
    try { v.src.disconnect(); v.gain.disconnect(); } catch { /* ignore */ }
    this.voices.delete(id);
  }

  /** Start decoding every looped tune in the project; resolves when they're all ready (or have failed). */
  async preload(project: Project): Promise<void> {
    const ids = new Set<string>();
    for (const track of project.tracks) if (track.kind === 'audio') for (const c of track.clips) if (c.loop && c.mediaId) ids.add(c.mediaId);
    for (const id of ids) this.buffer(project, id);
    const began = performance.now();
    while (performance.now() - began < 3000 && [...ids].some((id) => this.buffers.get(id) === 'loading')) await new Promise((r) => setTimeout(r, 15));
  }

  /** The decoded tune, or null while it is still being decoded. */
  private buffer(project: Project, mediaId: string): AudioBuffer | null {
    const have = this.buffers.get(mediaId);
    if (have && have !== 'loading' && have !== 'failed') return have;
    if (have) return null;
    const ctx = this.ctx;
    const blob = getData(mediaId);
    if (!ctx || !blob) return null;
    this.buffers.set(mediaId, 'loading');
    const name = project.media.find((m) => m.id === mediaId)?.name ?? '';
    void (async () => {
      try {
        const bytes = await (isRemote(blob) ? (await fetch(blob.url)).arrayBuffer() : blob.arrayBuffer());
        const decoded = await ctx.decodeAudioData(bytes);
        if (!isSeamlessLoop(name)) softenSeam(decoded);
        if (this.ctx === ctx) this.buffers.set(mediaId, decoded);
      } catch {
        this.buffers.set(mediaId, 'failed');
      }
    })();
    return null;
  }
}

/** A tune that wasn't made to loop can jump where its end meets its start: fade its last and first few milliseconds. */
function softenSeam(buf: AudioBuffer): void {
  const n = Math.min(Math.round(buf.sampleRate * SEAM_FADE), buf.length >> 2);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const g = i / n;
      d[i] *= g;
      d[d.length - 1 - i] *= g;
    }
  }
}
