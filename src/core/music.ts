/**
 * Framewright's own background music, made from scratch with plain maths (no samples, no
 * licences to worry about, works offline). Each tune is a short loop that is built so its end
 * flows straight back into its start: notes that ring past the last beat wrap round to the
 * beginning, so repeating the loop never clicks or hiccups.
 *
 * Pure maths → WAV bytes, so the tunes are identical on every device and can be unit-tested.
 */
import { createClipFromMedia } from './defaults';
import { wavBytes } from './sfx';
import type { Clip, MediaItem } from './types';

export type MusicId = 'retro' | 'arcade' | 'lofi';
export interface MusicDef { id: MusicId; name: string; description: string; bpm: number; bars: number; make: (rate: number) => Float32Array }

const TAU = Math.PI * 2;
const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
const frac = (x: number): number => x - Math.floor(x);

function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return (x / 4294967296) * 2 - 1; };
}

/** A loop being painted: sounds that run past the end wrap round to the start. */
class Loop {
  readonly n: number;
  readonly buf: Float32Array;
  constructor(readonly rate: number, seconds: number) {
    this.n = Math.round(seconds * rate);
    this.buf = new Float32Array(this.n);
  }
  /** Add a sound starting `at` seconds in and lasting `len` seconds. `voice(tt)` is its value `tt` seconds after it starts. */
  note(at: number, len: number, gain: number, voice: (tt: number) => number): void {
    const start = Math.round(at * this.rate), count = Math.max(1, Math.round(len * this.rate));
    for (let i = 0; i < count; i++) {
      const idx = (((start + i) % this.n) + this.n) % this.n;
      this.buf[idx] += gain * voice(i / this.rate);
    }
  }
}

/** Short fade at the very end of a note so it never ends with a click. */
const tail = (tt: number, len: number): number => Math.min(1, Math.max(0, (len - tt) / 0.006));

const pulse = (hz: number, duty: number) => (tt: number): number => (frac(tt * hz) < duty ? 1 : -1);
const tri = (hz: number) => (tt: number): number => 4 * Math.abs(frac(tt * hz) - 0.5) - 1;
const saw = (hz: number) => (tt: number): number => 2 * frac(tt * hz) - 1;

/** A kick drum: a sine that dives from high to low. */
function kick(len = 0.22, from = 150, to = 46, speed = 0.035) {
  return (tt: number): number => {
    const phase = TAU * (to * tt + (from - to) * speed * (1 - Math.exp(-tt / speed)));
    return Math.sin(phase) * Math.exp(-tt / (len * 0.4)) * tail(tt, len);
  };
}

/** Hiss with a quick fade: hi-hats (bright) and snares (fuller). */
function hiss(seed: number, decay: number, bright: boolean) {
  const n = rng(seed);
  let prev = 0, lp = 0;
  return (tt: number): number => {
    const w = n();
    let v: number;
    if (bright) { v = w - prev; prev = w; } else { lp += (w - lp) * 0.45; v = lp; }
    return v * Math.exp(-tt / decay);
  };
}

/** Run a gentle low-pass round the loop twice so the filter state at the seam is already "warm" — no click when it repeats. */
function smoothLoop(buf: Float32Array, hz: number, rate: number, passes = 1): void {
  const a = 1 - Math.exp((-TAU * hz) / rate);
  for (let p = 0; p < passes; p++) {
    let y = buf[buf.length - 1];
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < buf.length; i++) { y += (buf[i] - y) * a; if (round === 1) buf[i] = y; }
    }
  }
}

/** Duck a layer on every beat (the "pumping" dance-floor feel). */
function pump(l: Loop, beat: number, depth: number): void {
  const per = beat * l.rate;
  for (let i = 0; i < l.n; i++) {
    const ph = (i % per) / l.rate;
    l.buf[i] *= 1 - depth * Math.exp(-ph / 0.11);
  }
}

/** Scale to a steady loudness (so the tunes sit at similar volume), without ever going over `peak`. */
function finish(buf: Float32Array, rmsTarget = 0.16, peak = 0.9): Float32Array {
  let max = 1e-9, sum = 0;
  for (const v of buf) { max = Math.max(max, Math.abs(v)); sum += v * v; }
  const rms = Math.sqrt(sum / buf.length) || 1e-9;
  const g = Math.min(peak / max, rmsTarget / rms);
  for (let i = 0; i < buf.length; i++) buf[i] *= g;
  return buf;
}

/* ------------------------------------------------------------------ */
/* Retro 8-Bit — a bouncy game-show chiptune                           */
/* ------------------------------------------------------------------ */

function retro(rate: number): Float32Array {
  const bpm = 140, beat = 60 / bpm, step = beat / 4, eighth = beat / 2;
  const L = new Loop(rate, 8 * 4 * beat);
  // C  G  Am  F  C  G  F  G
  const bassRoots = [48, 43, 45, 41, 48, 43, 41, 43];
  const lead: number[][] = [
    [72, 76, 79, 76, 72, 76, 79, 84],
    [71, 74, 79, 74, 71, 74, 79, 83],
    [69, 72, 76, 72, 69, 72, 76, 81],
    [69, 72, 77, 72, 69, 72, 77, 84],
    [76, 79, 84, 79, 88, 84, 79, 76],
    [74, 79, 83, 79, 86, 83, 79, 74],
    [72, 77, 81, 77, 84, 81, 77, 72],
    [74, 79, 83, 86, 83, 79, 74, 71],
  ];
  for (let bar = 0; bar < 8; bar++) {
    const t0 = bar * 4 * beat;
    lead[bar].forEach((m, i) => {
      const len = eighth * 0.88;
      L.note(t0 + i * eighth, len, 0.2, (tt) => pulse(mtof(m), 0.25)(tt) * Math.exp(-tt / 0.22) * tail(tt, len));
    });
    for (let i = 0; i < 8; i++) {
      const m = bassRoots[bar] + (i % 2 ? 12 : 0), len = eighth * 0.92;
      L.note(t0 + i * eighth, len, 0.5, (tt) => tri(mtof(m))(tt) * tail(tt, len));
    }
    for (const s of [0, 8]) L.note(t0 + s * step, 0.2, 0.75, kick());
    for (const s of [4, 12]) { L.note(t0 + s * step, 0.15, 0.32, hiss(bar * 31 + s + 3, 0.05, false)); L.note(t0 + s * step, 0.1, 0.12, (tt) => tri(190)(tt) * Math.exp(-tt / 0.04)); }
    for (const s of [2, 6, 10, 14]) L.note(t0 + s * step, 0.06, 0.1, hiss(bar * 17 + s + 1, 0.018, true));
  }
  smoothLoop(L.buf, 9000, rate);
  return finish(L.buf);
}

/* ------------------------------------------------------------------ */
/* Arcade Pulse — an energetic synth quiz beat                         */
/* ------------------------------------------------------------------ */

function arcade(rate: number): Float32Array {
  const bpm = 128, beat = 60 / bpm, step = beat / 4;
  const bars = 8, total = bars * 4 * beat;
  const D = new Loop(rate, total); // drums (not pumped)
  const M = new Loop(rate, total); // melody and bass (pumped by the kick)
  // Am (2 bars) · F · C · G
  const roots = [45, 41, 48, 43];
  const triads = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 4 * beat, c = Math.floor(bar / 2);
    for (const s of [0, 4, 8, 12]) D.note(t0 + s * step, 0.24, 0.95, kick(0.24, 160, 48, 0.03));
    for (const s of [2, 6, 10, 14]) D.note(t0 + s * step, 0.07, 0.2, hiss(bar * 13 + s + 5, 0.03, true));
    for (const s of [4, 12]) for (const k of [0, 0.011, 0.022]) D.note(t0 + s * step + k, 0.12, 0.2, hiss(bar * 7 + s + k * 1000, 0.035, false));
    // Rolling bass on the off-beats.
    for (const s of [2, 6, 10, 14]) {
      const len = step * 1.7, hz = mtof(roots[c]);
      let lp = 0;
      M.note(t0 + s * step, len, 0.5, (tt) => { lp += (saw(hz)(tt) - lp) * (0.04 + 0.1 * Math.exp(-tt / 0.08)); return lp * tail(tt, len) * 1.8; });
    }
    // Bright arpeggio, sixteenth notes, two slightly out-of-tune saws.
    const pat = [0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 2, 1, 0, 1];
    pat.forEach((idx, i) => {
      const hz = mtof(triads[c][idx] + 12), len = step * 0.92;
      let lp = 0;
      M.note(t0 + i * step, len, 0.17, (tt) => { lp += ((saw(hz)(tt) + saw(hz * 1.006)(tt)) * 0.5 - lp) * (0.12 + 0.3 * Math.exp(-tt / 0.06)); return lp * Math.exp(-tt / 0.11) * tail(tt, len); });
    });
  }
  // Second half: a catchy hook on top.
  const hook: number[][] = [
    [76, 0, 79, 0, 84, 0, 79, 76],
    [74, 0, 79, 0, 76, 0, 72, 0],
    [74, 0, 79, 0, 83, 0, 79, 74],
    [71, 74, 79, 0, 83, 86, 83, 0],
  ];
  hook.forEach((notes, k) => notes.forEach((m, i) => {
    if (!m) return;
    const len = beat * 0.5 * 0.85, at = (4 + k) * 4 * beat + i * beat * 0.5, hz = mtof(m);
    M.note(at, len, 0.16, (tt) => pulse(hz, 0.5)(tt) * Math.exp(-tt / 0.3) * tail(tt, len));
  }));
  // Soft pad that rings over the bar lines — and over the loop's end.
  triads.forEach((tr, c) => tr.forEach((m) => {
    const at = c * 8 * beat, len = 8 * beat + 0.5, hz = mtof(m - 12);
    M.note(at, len, 0.07, (tt) => Math.sin(TAU * hz * tt) * Math.min(1, tt / 0.25) * tail(tt, len) * (tt > len - 0.5 ? Math.max(0, (len - tt) / 0.5) : 1));
  }));
  pump(M, beat, 0.55);
  const out = new Float32Array(M.n);
  for (let i = 0; i < out.length; i++) out[i] = M.buf[i] + D.buf[i];
  smoothLoop(out, 7500, rate);
  return finish(out);
}

/* ------------------------------------------------------------------ */
/* Chill Lo-Fi — soft, relaxed, swung                                  */
/* ------------------------------------------------------------------ */

function lofi(rate: number): Float32Array {
  const bpm = 80, beat = 60 / bpm;
  const bars = 8, L = new Loop(rate, bars * 4 * beat);
  const swing = (b: number): number => { const w = Math.floor(b * 2), f = b * 2 - w; return (w + (w % 2 ? 0.16 : 0) + f) / 2; }; // delay the off-beat eighths a little
  const chords = [[52, 55, 59, 64], [57, 60, 64, 67], [53, 57, 60, 64], [53, 55, 59, 62]]; // Cmaj7 · Am7 · Dm7 · G7
  const roots = [48, 45, 50, 43];
  // A soft electric-piano note: a sine with a little bell on top that dies away.
  const ep = (hz: number) => (tt: number): number =>
    (Math.sin(TAU * hz * tt) * Math.exp(-tt / 1.3) + 0.3 * Math.sin(TAU * hz * 2 * tt + 0.9 * Math.sin(TAU * hz * tt) * Math.exp(-tt / 0.25)) * Math.exp(-tt / 0.45)) * Math.min(1, tt / 0.004);
  const hits = [0, 1.5, 3, 4, 5.5, 7]; // in beats, across two bars
  chords.forEach((chord, c) => {
    const base = c * 8;
    for (const h of hits) chord.forEach((m, i) => L.note((base + h) * beat + i * 0.013, 1.9, h % 4 === 0 ? 0.15 : 0.11, (tt) => ep(mtof(m))(tt) * tail(tt, 1.9)));
    for (const h of [0, 3, 4, 6.5]) { const len = beat * 1.4; L.note((base + h) * beat, len, 0.5, (tt) => Math.sin(TAU * mtof(roots[c]) * tt) * Math.min(1, tt / 0.01) * Math.exp(-tt / 0.9) * tail(tt, len)); }
  });
  // A gentle top line.
  const tune: [number, number][] = [[2.5, 71], [3, 72], [6, 76], [10.5, 72], [11, 76], [14, 79], [18.5, 74], [19, 77], [22, 81], [26.5, 74], [27, 71], [30, 67]];
  for (const [b, m] of tune) L.note(swing(b) * beat, 1.6, 0.12, (tt) => ep(mtof(m + 12))(tt) * tail(tt, 1.6));
  // Soft drums.
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * 4 * beat, second = bar % 2 === 1;
    for (const b of second ? [0, 2.25] : [0, 1.75, 2.5]) L.note(t0 + swing(b) * beat, 0.3, 0.7, kick(0.3, 120, 52, 0.045));
    for (const b of [1, 3]) { L.note(t0 + b * beat, 0.25, 0.26, hiss(bar * 5 + b * 3 + 2, 0.075, false)); L.note(t0 + b * beat, 0.12, 0.1, (tt) => Math.sin(TAU * 185 * tt) * Math.exp(-tt / 0.05)); }
    for (let e = 0; e < 8; e++) L.note(t0 + swing(e * 0.5) * beat, 0.07, e % 2 ? 0.06 : 0.1, hiss(bar * 19 + e + 11, 0.016, true));
  }
  // Old-record crackle.
  const r = rng(99);
  for (let i = 0; i < 70; i++) { const at = (0.5 + r() * 0.5) * (L.n / rate); L.note(at, 0.012, 0.025 * (0.4 + Math.abs(r())), (tt) => r() * Math.exp(-tt / 0.002)); }
  smoothLoop(L.buf, 3400, rate, 2);
  return finish(L.buf);
}

/* ------------------------------------------------------------------ */

export const MUSIC: MusicDef[] = [
  { id: 'retro', name: 'Retro 8-Bit', description: 'Upbeat chiptune game-show loop.', bpm: 140, bars: 8, make: retro },
  { id: 'arcade', name: 'Arcade Pulse', description: 'Energetic synth quiz beat.', bpm: 128, bars: 8, make: arcade },
  { id: 'lofi', name: 'Chill Lo-Fi', description: 'Soft, relaxed beat — easy listening for long compilations.', bpm: 80, bars: 8, make: lofi },
];

/** The file name a built-in tune is stored under (also how we know its loop is seamless). */
export const musicFileName = (def: Pick<MusicDef, 'name'>): string => `Music - ${def.name}.wav`;

/** True for the built-in tunes, whose end flows into their start (uploaded files get a tiny fade at the join instead). */
export function isSeamlessLoop(name: string): boolean {
  return MUSIC.some((d) => musicFileName(d) === name);
}

/** The tune as a 16-bit mono WAV file. */
export function musicFile(def: MusicDef, rate = 44100): File {
  return new File([wavBytes(def.make(rate), rate)], musicFileName(def), { type: 'audio/wav' });
}

/* ------------------------------------------------------------------ */
/* Ducking: dip the music under a cry or voice-over                    */
/* ------------------------------------------------------------------ */

export const MUSIC_DEFAULT_VOLUME = 0.18;
export const MUSIC_DUCK_VOLUME = 0.04;
export const MUSIC_FADE_OUT = 0.8;
const DUCK_DOWN = 0.12; // seconds to dip before the sound starts
const DUCK_UP = 0.5; // seconds to come back up afterwards

/**
 * Volume keyframes (clip-local seconds) that hold the music at `base`, dip to `duck` while any of
 * the `windows` ([start, end] seconds) is sounding, and glide back up afterwards. Windows that are
 * close together share one dip, so the music doesn't pump up and down between them.
 */
export function duckKeyframes(base: number, duck: number, windows: [number, number][], length: number): { t: number; v: number; ease: 'easeInOut' | 'linear' }[] {
  const sorted = windows.filter(([a, b]) => b > a && a < length).map(([a, b]) => [Math.max(0, a), Math.min(length, b)] as [number, number]).sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    if (last && w[0] - DUCK_DOWN < last[1] + DUCK_UP) last[1] = Math.max(last[1], w[1]);
    else merged.push([w[0], w[1]]);
  }
  const keys: { t: number; v: number; ease: 'easeInOut' | 'linear' }[] = [];
  const put = (t: number, v: number, ease: 'easeInOut' | 'linear'): void => {
    const last = keys[keys.length - 1];
    if (last && t <= last.t + 1e-6) { last.v = v; last.ease = ease; return; }
    keys.push({ t, v, ease });
  };
  for (const [a, b] of merged) {
    put(Math.max(0, a - DUCK_DOWN), base, 'easeInOut');
    put(a, duck, 'linear');
    put(b, duck, 'easeInOut');
    put(Math.min(length, b + DUCK_UP), base, 'linear');
  }
  return keys;
}

/* ------------------------------------------------------------------ */
/* Putting the music on the timeline                                   */
/* ------------------------------------------------------------------ */

/** Tunes up to this long repeat through the gap-free looping path; longer songs are laid end to end instead (decoding one whole would eat memory). */
const LOOP_MAX_SECONDS = 120;

/**
 * The clip(s) that carry a music file over `total` seconds from `start`: it plays at `volume`, dips to
 * 4% under each of `windows` (absolute timeline [start, end] pairs: cries, voice-overs), and fades out
 * over the last 0.8 s. A short tune repeats seamlessly; a long song just plays (and repeats only if the
 * video is longer than it).
 */
export function buildMusicClips(media: MediaItem, start: number, total: number, volume: number, windows: [number, number][]): Clip[] {
  const len = Math.max(0.1, media.duration);
  const make = (at: number, dur: number, loop: boolean, isLast: boolean): Clip => {
    const c = createClipFromMedia(media, at);
    c.name = 'Background music';
    c.duration = dur;
    c.volume = volume;
    c.loop = loop || undefined;
    if (isLast) c.fadeOut = Math.min(MUSIC_FADE_OUT, dur / 2);
    const keys = duckKeyframes(volume, MUSIC_DUCK_VOLUME, windows.map(([a, b]) => [a - at, b - at] as [number, number]), dur);
    if (keys.length) c.keyframes = { ...c.keyframes, volume: keys };
    return c;
  };
  if (len >= total - 0.01) return [make(start, total, false, true)];
  if (len <= LOOP_MAX_SECONDS) return [make(start, total, true, true)];
  const clips: Clip[] = [];
  for (let at = 0; at < total - 1e-6; at += len) clips.push(make(start + at, Math.min(len, total - at), false, at + len >= total - 1e-6));
  return clips;
}
