/**
 * Pause Challenge maker: short "pause on the target" videos.
 *
 * Two modes share one idea — a pool of pictures and one target that is only
 * lined up for a few frames at a time:
 *
 * - `rapid`: one centred picture changes every few frames (the classic
 *   pause-on-the-card reel).
 * - `circle`: pictures travel sideways on a conveyor through a fixed red
 *   circle; the target is exactly centred in the circle on chosen frames.
 *
 * Everything is planned in whole frames first (so the timing is exact and
 * testable), then turned into ordinary clips you can edit afterwards.
 */
import { createClipFromMedia, createShapeClip, createTextClip, createTrack, defaultShape } from './defaults';
import { pictureScale } from './quiz';
import { addUnderlayClip, createTrackAbove, projectDuration } from './timeline';
import type { Clip, MediaItem, Project, ShapeStyle, TextStyle, Track } from './types';

export type PauseMode = 'rapid' | 'circle';
export type PauseBackground = 'streaks' | 'speedlines' | 'rays' | 'dots' | 'gradient';

export interface PauseItem {
  media: MediaItem;
  /** Short name shown on the timeline, e.g. "Gengar 5/62". */
  label: string;
}

export interface PauseOptions {
  mode: PauseMode;
  /** Big hook at the top; the second line is drawn in the accent colour. */
  hook: string;
  /** Line under the picture, e.g. "What did you land on?". Empty = none. */
  cta: string;
  /** Small credit near the bottom edge. Empty = none. */
  watermark: string;
  durationSeconds: number;
  /** Rapid: frames each picture stays up. Circle: speed (a pass every 3× this). */
  framesPerCard: number;
  targetAppearances: number;
  /** Same seed + same settings = same order, every time. */
  seed: string;
  background: PauseBackground;
  bgColour: string;
  accent: string;
  /** Picture size multiplier, 0.7–1.2. */
  imageSize: number;
  sounds: { tick?: MediaItem; pop?: MediaItem };
  /** Optional imported picture/video behind everything (muted, fills the frame). */
  backgroundMedia?: MediaItem;
}

export const DEFAULT_PAUSE: Omit<PauseOptions, 'sounds' | 'backgroundMedia'> = {
  mode: 'rapid',
  hook: 'PAUSE ON\nGENGAR!',
  cta: 'What did you land on? Screenshot it and comment below',
  watermark: '@WhoDatMon',
  durationSeconds: 6,
  framesPerCard: 3,
  targetAppearances: 5,
  seed: 'gengar',
  background: 'streaks',
  bgColour: '#241254',
  accent: '#ffd23f',
  imageSize: 1,
};

/* ------------------------------------------------------------------ */
/* Seeded randomness                                                    */
/* ------------------------------------------------------------------ */

/** Small stable string hash (FNV-1a), so a typed seed means the same shuffle on every device. */
export function hashSeed(seed: string | number): number {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic random numbers from a seed (mulberry32). */
export function seededRng(seed: string | number): () => number {
  let a = hashSeed(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded sample of `count` items that always includes `mustInclude` (used for whole-set pools). */
export function seededSample<T>(items: T[], mustInclude: T, count: number, seed: string | number): T[] {
  const rng = seededRng(seed);
  const rest = items.filter((x) => x !== mustInclude);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const picked = rest.slice(0, Math.max(0, count - 1));
  // Keep the set's own order for the pool; the sequence shuffle happens later.
  const chosen = new Set<T>([mustInclude, ...picked]);
  return items.filter((x) => chosen.has(x));
}

/* ------------------------------------------------------------------ */
/* Planning (pure, frame-exact)                                         */
/* ------------------------------------------------------------------ */

export interface PausePlan {
  mode: PauseMode;
  fps: number;
  /** Whole frames in the challenge. */
  totalFrames: number;
  /** Exact length in seconds (totalFrames / fps). */
  duration: number;
  /** Rapid: frames per picture. Circle: frames between one picture centring and the next. */
  stepFrames: number;
  /** Item index for every slot (rapid) or pass (circle). */
  sequence: number[];
  /** Slot/pass indexes where the target is lined up. */
  targetSlots: number[];
  /** Frame each slot starts (rapid) or each pass centres in the circle (circle). */
  slotFrames: number[];
  /** Seconds (from the challenge start) when the target is lined up. */
  targetTimes: number[];
}

/**
 * Where the target appearances go: spread evenly through the video with a
 * little seeded jitter, never in the first or last slot, never twice in a row.
 */
export function chooseTargetSlots(slotCount: number, appearances: number, seed: string | number): number[] {
  const available = slotCount - 2; // slots 1 .. slotCount-2
  if (available <= 0) return [];
  const count = Math.max(0, Math.min(Math.floor(appearances), available));
  if (!count) return [];
  const rng = seededRng(`${seed}:targets`);
  const span = available / count;
  const slots: number[] = [];
  for (let i = 0; i < count; i++) {
    const centre = 1 + (i + 0.5) * span - 0.5;
    const jitter = (rng() * 2 - 1) * span * 0.28;
    let slot = Math.round(centre + jitter);
    // Keep a gap after the previous appearance and room for the ones still to come.
    const min = slots.length ? slots[slots.length - 1] + 2 : 1;
    const max = slotCount - 2 - (count - 1 - i) * 2;
    slot = Math.max(min, Math.min(Math.max(min, max), slot));
    slots.push(slot);
  }
  return slots;
}

/**
 * The order pictures appear in: the target exactly `appearances` times, and
 * no non-target picture twice in a row when the pool has at least two others.
 */
export function buildSequence(poolSize: number, targetIndex: number, slotCount: number, appearances: number, seed: string | number): number[] {
  const targetSlots = new Set(chooseTargetSlots(slotCount, appearances, seed));
  const others = Array.from({ length: poolSize }, (_, i) => i).filter((i) => i !== targetIndex);
  const rng = seededRng(`${seed}:order`);
  const sequence: number[] = [];
  for (let slot = 0; slot < slotCount; slot++) {
    if (targetSlots.has(slot) || !others.length) {
      sequence.push(targetIndex);
      continue;
    }
    const prev = sequence[sequence.length - 1];
    const choices = others.length > 1 ? others.filter((i) => i !== prev) : others;
    sequence.push(choices[Math.floor(rng() * choices.length)]);
  }
  return sequence;
}

/** Frames between conveyor passes: three times the rapid step, so the target is centred only briefly. */
export const circlePassFrames = (framesPerCard: number): number => Math.max(6, Math.round(framesPerCard) * 3);

/** Plan a challenge in whole frames. The same inputs always give the same plan. */
export function planPause(
  fps: number,
  poolSize: number,
  targetIndex: number,
  o: Pick<PauseOptions, 'mode' | 'durationSeconds' | 'framesPerCard' | 'targetAppearances' | 'seed'>,
): PausePlan {
  const rate = Math.max(1, fps);
  const wantedFrames = Math.max(rate, Math.round(o.durationSeconds * rate));
  const framesPerCard = Math.max(1, Math.round(o.framesPerCard));
  let stepFrames: number;
  let slotFrames: number[];
  let totalFrames: number;
  if (o.mode === 'rapid') {
    stepFrames = framesPerCard;
    const slotCount = Math.max(3, Math.floor(wantedFrames / stepFrames));
    totalFrames = slotCount * stepFrames; // whole slots only, so every picture gets the same frames
    slotFrames = Array.from({ length: slotCount }, (_, i) => i * stepFrames);
  } else {
    stepFrames = circlePassFrames(framesPerCard);
    totalFrames = wantedFrames;
    // The conveyor is already moving when the video starts: the first picture
    // centres a few frames in, then one centres every `stepFrames` frames.
    const offset = Math.floor(stepFrames / 2) + 1;
    slotFrames = [];
    for (let f = offset; f < totalFrames - 1; f += stepFrames) slotFrames.push(f);
    if (slotFrames.length < 3) slotFrames = [stepFrames, stepFrames * 2, stepFrames * 3];
  }
  const sequence = buildSequence(poolSize, targetIndex, slotFrames.length, o.targetAppearances, o.seed);
  const targetSlots = sequence.flatMap((item, slot) => (item === targetIndex ? [slot] : []));
  return {
    mode: o.mode,
    fps: rate,
    totalFrames,
    duration: totalFrames / rate,
    stepFrames,
    sequence,
    targetSlots,
    slotFrames,
    targetTimes: targetSlots.map((slot) => slotFrames[slot] / rate),
  };
}

/* ------------------------------------------------------------------ */
/* Layout                                                               */
/* ------------------------------------------------------------------ */

export interface PauseLayout {
  /** Pictures are fitted into a square this many pixels across. */
  box: number;
  /** Picture centre, as a fraction of the height from the frame centre. */
  centreY: number;
  hookY: number;
  ctaY: number;
  /** Circle mode: distance between neighbouring picture centres, in pixels. */
  spacing: number;
  /** Circle mode: red ring diameter, in pixels. */
  circleDiameter: number;
}

export function pauseLayout(W: number, H: number, mode: PauseMode, imageSize: number): PauseLayout {
  const size = Math.min(1.2, Math.max(0.7, imageSize || 1));
  const box = Math.round(Math.min(W * 0.86, H * (mode === 'rapid' ? 0.44 : 0.37)) * size);
  return {
    box,
    centreY: 0.02,
    hookY: -0.365,
    ctaY: 0.355,
    spacing: Math.round(box * 0.92 + W * 0.06),
    circleDiameter: Math.round(Math.min(W * 0.78, box * 0.98)),
  };
}

/**
 * Circle mode geometry: a picture whose centre passes the frame centre on
 * `centreFrame` is this far from the centre (fraction of the width, + = right)
 * on `frame`. Pictures travel right to left at a constant speed.
 */
export function circleXAtFrame(centreFrame: number, frame: number, spacingPx: number, passFrames: number, W: number): number {
  return ((centreFrame - frame) * (spacingPx / passFrames)) / W;
}

/* ------------------------------------------------------------------ */
/* Building clips                                                       */
/* ------------------------------------------------------------------ */

function textClip(start: number, dur: number, y: number, style: Partial<TextStyle>): Clip {
  const c = createTextClip(start, { shadowBlur: 0, shadowOffsetY: 6, animIn: 'none', animOut: 'none', ...style }, dur);
  c.transform = { ...c.transform, y };
  return c;
}

/** Hook text with the second line in the accent colour (Framewright's {#hex|text} markup). */
export function hookMarkup(hook: string, accent: string): string {
  const lines = hook.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return lines[0] ?? '';
  const [first, ...rest] = lines;
  return `${first}\n{${accent}|${rest.join(' ')}}`;
}

function hookFontSize(hook: string, W: number): number {
  const longest = Math.max(1, ...hook.split('\n').map((l) => l.trim().length));
  // Archivo Black capitals average about 0.72em wide; keep the longest line inside the frame.
  return Math.max(28, Math.min(Math.round(W * 0.105), Math.floor((W * 0.92) / (longest * 0.72))));
}

function darken(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - k)).toString(16).padStart(2, '0')).join('');
}

function lighten(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * k));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

/**
 * Add a pause challenge to the end of a project (like the Quiz maker does).
 * Returns the new project, the time range it occupies and its frame plan.
 */
export function buildPauseChallenge(
  p: Project,
  items: PauseItem[],
  targetIndex: number,
  o: PauseOptions,
): { project: Project; start: number; end: number; plan: PausePlan } {
  if (items.length < 2) throw new Error('A pause challenge needs the target and at least one other picture.');
  if (targetIndex < 0 || targetIndex >= items.length) throw new Error('Choose which picture is the target.');
  const { width: W, height: H, fps } = p.settings;
  const plan = planPause(fps, items.length, targetIndex, o);
  const start = projectDuration(p);
  const dur = plan.duration;
  const layout = pauseLayout(W, H, o.mode, o.imageSize);
  let q = p;

  // Background for the whole challenge, underneath everything: an imported
  // picture/video if one was chosen, otherwise an animated Framewright style.
  if (o.backgroundMedia) {
    const bg = createClipFromMedia(o.backgroundMedia, start);
    bg.duration = dur;
    bg.fit = 'cover';
    bg.muted = true;
    bg.volume = 0;
    bg.name = 'Pause background';
    q = addUnderlayClip(q, bg);
  } else {
    const bgStyle: ShapeStyle = { ...defaultShape(o.background, p.settings), fill: o.bgColour };
    if (o.background === 'speedlines') bgStyle.fill2 = lighten(o.bgColour, 0.25);
    if (o.background === 'streaks') { bgStyle.fill2 = lighten(o.bgColour, 0.3); bgStyle.color2 = darken(o.bgColour, 0.25); }
    const bg = createShapeClip(bgStyle, start, dur);
    bg.name = 'Pause background';
    q = addUnderlayClip(q, bg);
  }

  // Tracks, back to front (clips on one track can't overlap, so each layer gets its own).
  const conveyorTracks = o.mode === 'circle' ? 4 : 1;
  const names = [
    'Pause target glow',
    ...Array.from({ length: conveyorTracks }, (_, i) => (o.mode === 'circle' ? `Pause conveyor ${i + 1}` : 'Pause picture')),
    'Pause red circle',
    'Pause hook',
    'Pause call to action',
    'Pause watermark',
  ];
  const tracks: Track[] = names.map((n) => createTrack('visual', n));
  const T = { glow: 0, picture: 1, circle: 1 + conveyorTracks, hook: 2 + conveyorTracks, cta: 3 + conveyorTracks, watermark: 4 + conveyorTracks };
  const put = (i: number, c: Clip) => { tracks[i].clips.push(c); };

  const pictureClip = (item: PauseItem, at: number, length: number, isTarget: boolean): Clip => {
    const c = createClipFromMedia(item.media, at);
    c.duration = length;
    c.fit = 'contain';
    c.muted = true;
    c.volume = 0;
    c.name = isTarget ? `Target · ${item.label}` : item.label;
    c.transform = { ...c.transform, y: layout.centreY, scale: pictureScale(p, item.media, layout.box) };
    return c;
  };

  if (o.mode === 'rapid') {
    plan.sequence.forEach((itemIndex, slot) => {
      const at = start + plan.slotFrames[slot] / fps;
      const length = plan.stepFrames / fps;
      const isTarget = itemIndex === targetIndex;
      put(T.picture, pictureClip(items[itemIndex], at, length, isTarget));
      if (isTarget) {
        // A gold halo behind the target so a successful pause reads instantly.
        const m = items[itemIndex].media;
        const mw = m.width ?? 1, mh = m.height ?? 1;
        const dw = (layout.box * mw) / Math.max(mw, mh), dh = (layout.box * mh) / Math.max(mw, mh);
        const glow = createShapeClip(
          { ...defaultShape('rect'), width: dw + 30, height: dh + 30, radius: 42, fill: 'transparent', stroke: o.accent, strokeWidth: 12, glow: 36, glowColor: o.accent },
          at, length,
        );
        glow.name = 'Target glow';
        glow.transform = { ...glow.transform, y: layout.centreY };
        put(T.glow, glow);
      }
    });
  } else {
    // Conveyor: each picture crosses the frame at a constant speed, centred
    // in the red circle exactly on its pass frame. Neighbouring pictures
    // overlap in time (they're side by side), so passes round-robin over
    // four tracks; clips are trimmed at the challenge edges.
    const halfTravelFrames = ((W * 0.78) / layout.spacing) * plan.stepFrames;
    plan.sequence.forEach((itemIndex, pass) => {
      const centreFrame = plan.slotFrames[pass];
      const fromFrame = Math.max(0, centreFrame - halfTravelFrames);
      const toFrame = Math.min(plan.totalFrames, centreFrame + halfTravelFrames);
      const at = start + fromFrame / fps;
      const length = (toFrame - fromFrame) / fps;
      const isTarget = itemIndex === targetIndex;
      const c = pictureClip(items[itemIndex], at, length, isTarget);
      const xFrom = circleXAtFrame(centreFrame, fromFrame, layout.spacing, plan.stepFrames, W);
      const xTo = circleXAtFrame(centreFrame, toFrame, layout.spacing, plan.stepFrames, W);
      c.transform = { ...c.transform, x: xFrom };
      c.keyframes = { x: [{ t: 0, v: xFrom, ease: 'linear' }, { t: length, v: xTo, ease: 'linear' }] };
      put(T.picture + (pass % conveyorTracks), c);
    });
    const ring = createShapeClip(
      { ...defaultShape('ellipse'), width: layout.circleDiameter, height: layout.circleDiameter, fill: 'transparent', stroke: '#ff2d2d', strokeWidth: Math.max(10, Math.round(W * 0.014)), glow: 20, glowColor: '#ff2d2d' },
      start, dur,
    );
    ring.name = 'Red circle';
    ring.transform = { ...ring.transform, y: layout.centreY };
    put(T.circle, ring);
  }

  // Hook, call to action and watermark stay up for the whole challenge.
  const hook = o.hook.trim();
  if (hook) {
    const c = textClip(start, dur, layout.hookY, {
      content: hookMarkup(hook, o.accent),
      fontFamily: 'Archivo Black',
      fontSize: hookFontSize(hook, W),
      color: '#ffffff',
      uppercase: true,
      lineHeight: 1.04,
      strokeColor: 'rgba(0,0,0,0.55)',
      strokeWidth: 6,
      boxWidth: 0.94,
      shadowColor: 'rgba(0,0,0,0.4)',
    });
    c.name = 'Pause hook';
    put(T.hook, c);
  }
  const cta = o.cta.trim();
  if (cta) {
    const c = textClip(start, dur, layout.ctaY, {
      content: cta,
      fontFamily: 'Archivo Black',
      fontSize: Math.round(W * 0.042),
      color: '#ffffff',
      lineHeight: 1.15,
      strokeColor: 'rgba(0,0,0,0.55)',
      strokeWidth: 5,
      boxWidth: 0.9,
      shadowColor: 'rgba(0,0,0,0.4)',
    });
    c.name = 'Pause call to action';
    put(T.cta, c);
  }
  const mark = o.watermark.trim();
  if (mark) {
    const fs = Math.round(Math.min(W, H) * 0.03);
    const wm = textClip(start, dur, 0.5 - (fs * 1.1 + H * 0.014) / H, {
      content: mark, fontFamily: 'Archivo Black', fontSize: fs, color: '#ffffff', strokeWidth: 0,
      align: 'center', singleLine: true, boxWidth: 0.8, shadowOffsetY: 0,
    });
    wm.name = 'Channel watermark';
    wm.transform = { ...wm.transform, opacity: 0.35 };
    put(T.watermark, wm);
  }

  for (const t of tracks) if (t.clips.length) q = createTrackAbove(q, t);

  // Sounds: a soft tick as pictures change (every third slot in rapid mode,
  // so the clips never pile up) and a pop on each target appearance.
  const ticks: Clip[] = [];
  const pops: Clip[] = [];
  const snd = (m: MediaItem | undefined, at: number, volume: number, list: Clip[]) => {
    if (!m) return;
    const c = createClipFromMedia(m, at);
    c.name = m.name;
    c.volume = volume;
    c.duration = Math.min(c.duration, Math.max(0.05, start + dur - at));
    list.push(c);
  };
  plan.sequence.forEach((itemIndex, slot) => {
    const at = start + plan.slotFrames[slot] / fps;
    if (o.mode === 'circle' || slot % 3 === 0) snd(o.sounds.tick, at, 0.35, ticks);
    if (itemIndex === targetIndex) snd(o.sounds.pop, at, 0.85, pops);
  });
  for (const [name, list] of [['Pause ticks', ticks], ['Pause target pops', pops]] as const) {
    if (!list.length) continue;
    const at = createTrack('audio', name);
    at.clips = list.slice().sort((a, b) => a.start - b.start);
    q = { ...q, tracks: [...q.tracks, at] };
  }

  return { project: q, start, end: start + dur, plan };
}
