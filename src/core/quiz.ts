/**
 * Quiz maker: turns a list of questions into finished "guess who / guess what"
 * rounds — background, title, hidden picture that's revealed, four answer
 * buttons, countdown, the right answer turning green, and sound effects.
 * Everything it makes is ordinary clips you can edit afterwards.
 */
import { createClipFromMedia, createShapeClip, createTextClip, createTrack, defaultShape } from './defaults';
import { createEffect } from './effects';
import { buildMusicClips, MUSIC_DEFAULT_VOLUME, type MusicId } from './music';
import { createMask } from './masks';
import { addUnderlayClip, createTrackAbove, projectDuration } from './timeline';
import type { Clip, ClipMotion, MediaItem, Project, QuizMeta, ShapeStyle, TextStyle, Track } from './types';

export type HideMode = 'zoom' | 'silhouette' | 'blur' | 'pixelate' | 'none';

export interface QuizRound {
  picture: MediaItem;
  answers: string[]; // 2–4
  correct: number;
  /** 'zoom' mode: the point to zoom in on, as fractions of the picture (0..1). Defaults to the centre. */
  focus?: { x: number; y: number };
  /** Four-picture rounds (spot the shiny, odd one out): the pictures in the order shown (A, B, C, D); `correct` is the winner. */
  variants?: MediaItem[];
  /** Four-picture rounds: a short line shown with the winning card at the reveal, e.g. "ONLY DRAGON-TYPE". Guess the fusion: both names, e.g. "CHARIZARD + SNORLAX". */
  note?: string;
  /**
   * Detail detective: where each picture's deliberate mistake is (0–1 of the picture's width/height),
   * in the same order as `variants`; circled at the reveal. null = no mistake (the real one).
   */
  marks?: (MarkBox | null)[];
  /** 'zoom' mode: this round's own zoom (overrides the quiz-wide setting). */
  zoom?: number;
  /** Guess the cry: the Pokémon's cry, played near the start of the round and again halfway through the countdown. */
  audio?: MediaItem;
  /** Pokédex quiz: the entry shown in the quote box (the Pokémon's name already replaced by _____). */
  quote?: string;
  /** Higher or lower: the question banner for this round, e.g. "WHO IS HEAVIER?". */
  question?: string;
  /** Higher or lower: the stat shown on each card at the reveal, in the order the cards are shown, e.g. "45.0 kg". */
  values?: string[];
}

/** A spot on a picture, as fractions of its width and height. */
export interface MarkBox { x: number; y: number; w: number; h: number }
/**
 * Quiz types. 'guess' = who's that? (one picture, text answers). The rest use four picture cards A–D:
 * 'shiny' = spot the real shiny, 'odd' = odd one out, 'fake' = spot the fake shiny (three real
 * shinies and one fan recolour), 'detail' = detail detective (the real one among three with a mistake).
 */
export type QuizKind = 'guess' | 'shiny' | 'odd' | 'fake' | 'detail' | 'cry' | 'zoomout' | 'hilo' | 'dex' | 'fusion';
/**
 * Quiz types laid out as four picture cards (A–D). 'cry' = guess the cry (the answer is heard),
 * 'dex' = Pokédex entry quiz (a quote box above the cards).
 */
export const isGridKind = (k?: QuizKind) => !!k && ['shiny', 'odd', 'fake', 'detail', 'cry', 'dex'].includes(k);
/** Higher or lower: two big cards, one stat. */
export const isVersusKind = (k?: QuizKind) => k === 'hilo';
/** Zoom-out / pixel reveal: one big card that sharpens over the countdown. */
export const isSingleKind = (k?: QuizKind) => k === 'zoomout';
/** Guess the fusion: a pixel-art mash-up of two Pokémon; the two originals and both names appear at the reveal. */
export const isFusionKind = (k?: QuizKind) => k === 'fusion';

export interface QuizOptions {
  title: string;
  firstRound: number;
  showRound: boolean;
  thinkSeconds: number;
  revealSeconds: number;
  hide: HideMode;
  /** 'zoom' mode: how far in the question shot is zoomed (2 = twice as close). */
  zoom: number;
  background: 'streaks' | 'speedlines' | 'rays' | 'dots' | 'gradient';
  /** Spiky "explosion" behind the picture. */
  burst: boolean;
  /** Opening title card: the title slams in over a starburst, then crossfades into round 1. */
  intro: boolean;
  introSeconds: number;
  /** Sound under the intro title: an original dramatic sting, a plain boom, or none. */
  introSound: 'sting' | 'boom' | 'none';
  /** 'guess' = who's that? (one picture, text answers). 'shiny' = spot the real shiny, 'odd' = odd one out (both four pictures A–D). */
  kind?: QuizKind;
  /** Line under the intro title: the round number, your own words, or nothing. */
  introSub: 'round' | 'custom' | 'none';
  introText: string;
  bgColour: string;
  accent: string; // title / letters colour
  countdown: 'bar' | 'ring' | 'none';
  /** Add a 5-second "What was your score?" end card after the last round (room left at the sides for YouTube's end-screen elements). */
  endScreen?: boolean;
  /** Small credit near the bottom edge of every frame, at 35% opacity. Empty = none. */
  watermark?: string;
  /** Long quizzes (15+ rounds): thinking time shrinks across the thirds of the video (+1 s, normal, −1 s) with an EASY / MEDIUM / HARD label. */
  ramp?: boolean;
  /** Zoom-out quiz: start zoomed in and pull back, or start blocky and sharpen. */
  zoomStyle?: 'zoom' | 'pixel';
  /** Answer buttons: text and button size (1 = normal, up to 1.6). */
  answerSize: number;
  /** 2×2 grid, or one answer per row (wider buttons for long answers). */
  answerLayout: 'grid' | 'list';
  /** Background music under the whole video: one of the built-in loops, an uploaded file, or none. */
  music?: MusicId | 'custom' | 'none';
  /** How loud the music is (0–1). It dips to 4% under cries and voice-overs. */
  musicVolume?: number;
  sounds: { music?: MediaItem; tick?: MediaItem; tock?: MediaItem; ding?: MediaItem; whoosh?: MediaItem; boom?: MediaItem; sting?: MediaItem; sparkle?: MediaItem; introVoice?: MediaItem };
}

export const DEFAULT_QUIZ: Omit<QuizOptions, 'sounds'> = {
  title: "WHO'S THAT\nPOKÉMON?", firstRound: 1, showRound: true, thinkSeconds: 5, revealSeconds: 3,
  hide: 'zoom', zoom: 3.5, background: 'streaks', bgColour: '#e3141f', accent: '#ffd23f', countdown: 'bar', answerSize: 1, answerLayout: 'grid',
  burst: true, intro: true, introSeconds: 2.5, introSound: 'boom', introSub: 'round', introText: '',
  endScreen: false, watermark: '@WhoDatMon', ramp: false, zoomStyle: 'zoom', music: 'none', musicVolume: MUSIC_DEFAULT_VOLUME,
};

export const SHINY_TITLE = 'SPOT THE\nREAL SHINY!';
export const ODD_TITLE = 'ODD ONE OUT!';
export const FAKE_TITLE = 'SPOT THE\nFAKE SHINY!';
export const DETAIL_TITLE = 'DETAIL\nDETECTIVE!';
export const CRY_TITLE = 'GUESS THE CRY!';
export const ZOOMOUT_TITLE = 'ZOOM OUT QUIZ!';
export const HILO_TITLE = 'HIGHER OR LOWER!';
export const DEX_TITLE = 'POKÉDEX QUIZ!';
export const FUSION_TITLE = 'GUESS THE FUSION!';
/** The default title for each quiz type. */
export const QUIZ_TITLES: Record<QuizKind, string> = {
  guess: "WHO'S THAT\nPOKÉMON?", shiny: SHINY_TITLE, odd: ODD_TITLE, fake: FAKE_TITLE, detail: DETAIL_TITLE,
  cry: CRY_TITLE, zoomout: ZOOMOUT_TITLE, hilo: HILO_TITLE, dex: DEX_TITLE, fusion: FUSION_TITLE,
};
/** A short question under the title, where the title alone doesn't say what to look for. */
export const QUIZ_HINTS: Partial<Record<QuizKind, string>> = { fake: 'One of these is a fan recolour', detail: 'Only one is drawn right', cry: 'Who makes this sound?', dex: 'Whose entry is this?' };
export const SHINY_GREEN = '#00E676';
const LETTERS = ['A)', 'B)', 'C)', 'D)'];
/** Archivo Black capital widths, per 100 px of font size (measured), for sizing labels without a canvas. */
const ARCHIVO_CAPS: Record<string, number> = {
  A: 78, B: 78, C: 78, D: 78, E: 72, F: 67, G: 83, H: 83, I: 39, J: 67, K: 83, L: 67, M: 94, N: 83, O: 83, P: 72, Q: 83, R: 78, S: 72,
  T: 72, U: 83, V: 78, W: 100, X: 78, Y: 78, Z: 72, ' ': 33, '-': 33, '!': 33, '?': 61, '.': 33, ',': 33, "'": 30, '’': 30, '&': 83,
};
/** How wide a line of Archivo Black capitals is at `size` px (a close estimate). */
export function capsWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of text.toUpperCase()) w += ARCHIVO_CAPS[ch] ?? (/\d/.test(ch) ? 67 : 80);
  return (w / 100) * size;
}

/**
 * The reveal note: a navy label with a green edge and white capitals across
 * the bottom of the winning card. Always one line: the letters get smaller
 * to fit (the renderer measures the real text too, so it can never wrap),
 * and the label never goes past the edge of the video.
 */
export function revealNoteStyle(note: string, tile: number, W: number, cardX = 0): Partial<TextStyle> {
  const content = note.trim().replace(/\s+/g, ' ');
  // As wide as a bit more than the card, but never past the edge of the video.
  const maxW = Math.max(tile * 0.6, Math.min(tile * 1.25, (1 - 2 * Math.abs(cardX) - 0.05) * W));
  const big = tile * 0.1;
  // Room for the label's padding and border inside that width.
  const size = Math.max(8, Math.floor(Math.min(big, (maxW * 0.9 - 12) / Math.max(1, capsWidth(content, 1)))));
  return {
    content, fontFamily: 'Archivo Black', fontSize: size, color: '#ffffff', uppercase: true, lineHeight: 1.08, letterSpacing: 0,
    background: '#1b2a57', backgroundBorder: SHINY_GREEN, backgroundBorderWidth: 6, backgroundPadding: Math.round(size * 0.45), backgroundRadius: Math.round(size * 0.6),
    backgroundBlock: true, singleLine: true,
    boxWidth: Math.min(0.98, (maxW * 0.9 - 12) / W), align: 'center', shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 6,
  };
}

/** Where the Mystery sting's hit lands in its sound file (seconds). */
const STING_HIT = 0.38;

/**
 * Spot-the-shiny layout: where the four picture tiles and the A–D buttons go
 * (x, y from the centre as fractions of the frame; sizes in pixels).
 * Tall and square videos get a 2 × 2 grid, wide ones four in a row.
 */
export function shinyLayout(W: number, H: number, dex = false): { tile: number; tiles: { x: number; y: number }[]; buttons: { x: number; y: number }[]; btnWidth: number } {
  const cols = W > H * 1.2 ? 4 : 2, rows = 4 / cols;
  // The Pokédex quiz makes room for its quote box: the cards start lower.
  const top = dex ? (cols === 4 ? -0.15 : -0.1) : -0.265, bottom = dex && cols === 2 ? 0.245 : 0.215, gap = Math.min(W, H) * 0.035;
  const tile = Math.floor(Math.min((W * 0.92 - gap * (cols - 1)) / cols, (H * (bottom - top) - gap * (rows - 1)) / rows));
  const cy = (top + bottom) / 2;
  const tiles = Array.from({ length: 4 }, (_, i) => ({
    x: ((i % cols) - (cols - 1) / 2) * (tile + gap) / W,
    y: cy + (Math.floor(i / cols) - (rows - 1) / 2) * (tile + gap) / H,
  }));
  const btnWidth = Math.min(0.2, (tile * cols + gap * (cols - 1)) / W / 4 - 0.02);
  const span = cols === 4 ? (tile + gap) / W : 0.23;
  const buttons = Array.from({ length: 4 }, (_, i) => ({ x: (i - 1.5) * span, y: dex && cols === 2 ? 0.318 : 0.3 }));
  return { tile, tiles, buttons, btnWidth };
}

/**
 * Guess the fusion: where everything goes. The question shows one big card with the fused sprite in the middle.
 * At the reveal that card shrinks and moves up, the two originals appear side by side underneath it (with a "+"
 * between them) and a one-line green pill with both names sits at the bottom.
 * Positions are fractions from the frame's centre; sizes are pixels. Pure, so it can be tested.
 */
export interface FusionLayout {
  wide: boolean;
  /** Question: the card's size and centre. */
  box: number; qy: number;
  /** Reveal: the shrunken fusion card's size and centre. */
  card: number; cardY: number;
  /** Reveal: the two originals' tile size, their centres, and the "+" between them. */
  tile: number; tiles: { x: number; y: number }[]; plus: { x: number; y: number };
  /** Reveal: the name pill's centre, the biggest letters it may use, and the widest it may be (pixels). */
  pillY: number; pillFont: number; pillMax: number;
  countdownY: number;
}
export function fusionLayout(W: number, H: number): FusionLayout {
  const wide = W > H * 1.2;
  const box = Math.floor(wide ? Math.min(H * 0.52, W * 0.4) : W * 0.78), qy = wide ? 0.05 : 0;
  // The reveal stack starts just under the round counter and ends above the bottom edge.
  const top = H * (0.5 - 0.255) + W * 0.04 * 0.65 + H * 0.012, bottom = H * 0.95;
  const gap = Math.round(H * (wide ? 0.025 : 0.025)), pillFont = Math.round(Math.min(W, H) * 0.062), pillH = Math.round(pillFont * 2.1);
  const room = bottom - top - 2 * gap - pillH;
  const tile = Math.floor(Math.min(W * 0.36, wide ? H * 0.26 : W * 0.36, room * 0.45));
  const card = Math.floor(Math.max(tile, Math.min(W * 0.5, box * 0.7, room - tile)));
  const total = card + tile + 2 * gap + pillH, offset = Math.max(0, (bottom - top - total) / 2);
  const cardPx = top + offset + card / 2;
  const rowPx = top + offset + card + gap + tile / 2;
  const pillPx = top + offset + card + gap + tile + gap + pillH / 2;
  const sep = Math.round(tile * 0.42); // the "+" sits in this much room between the two tiles
  const f = (px: number) => (px - H / 2) / H;
  return {
    wide, box, qy, card, cardY: f(cardPx), tile,
    tiles: [-1, 1].map((d) => ({ x: (d * (tile + sep)) / 2 / W, y: f(rowPx) })),
    plus: { x: 0, y: f(rowPx) },
    pillY: f(pillPx), pillFont, pillMax: Math.round(W * 0.92),
    countdownY: wide ? 0.43 : 0.445,
  };
}

/** Title letter size for a wide fusion video: every line fits across the frame and all the lines fit in the space above the counter. */
export function fusionTitleSize(title: string, W: number, H: number, base: number): number {
  const lines = title.split('\n'), widest = Math.max(1, ...lines.map((l) => capsWidth(l.trim().toUpperCase(), 1)));
  return Math.max(24, Math.floor(Math.min(base, (W * 0.86) / widest, (H * 0.22) / lines.length)));
}

/** The green name pill for a fusion reveal: one line, letters shrink to fit the width, the pill hugs the text. */
export function fusionPillStyle(label: string, L: Pick<FusionLayout, 'pillFont' | 'pillMax'>, W: number): Partial<TextStyle> {
  const content = label.trim().replace(/\s+/g, ' ');
  const pad = (n: number) => Math.round(n * 0.45);
  // Room for the pill's padding and border inside the widest allowed width.
  const fit = (L.pillMax - 2 * pad(L.pillFont) - 20) / Math.max(1, capsWidth(content, 1) * 1.08);
  const size = Math.max(8, Math.floor(Math.min(L.pillFont, fit)));
  const wanted = capsWidth(content, size) * 1.08 + 2 * pad(size) + 20;
  return {
    ...greenPillStyle(content, size * 10, W),
    fontSize: size, backgroundPadding: pad(size), backgroundRadius: Math.round(size * 0.6),
    boxWidth: Math.min(0.98, Math.min(L.pillMax, wanted * 1.1) / W),
  };
}

const INTRO = 1;

/** Where the Pokédex quiz's quote box sits (centre, as a fraction of the height). */
export const QUOTE_Y = -0.19;

/**
 * Higher or lower: two big cards, side by side on wide videos and one above the other on tall ones.
 * Positions are fractions from the centre; `tile` is the card size in pixels.
 */
export function versusLayout(W: number, H: number): { tile: number; tiles: { x: number; y: number }[]; wide: boolean; countdownY: number } {
  const wide = W > H * 1.2;
  if (wide) {
    const gap = W * 0.03;
    const tile = Math.floor(Math.min((W * 0.92 - gap) / 2, H * 0.52));
    return { tile, wide, countdownY: 0.43, tiles: [-1, 1].map((d) => ({ x: (d * (tile + gap)) / 2 / W, y: 0.04 })) };
  }
  const tile = Math.floor(Math.min(W * 0.56, H * 0.29)), th = tile / H;
  const y1 = -0.22 + th / 2;
  return { tile, wide, countdownY: 0.445, tiles: [{ x: 0, y: y1 }, { x: 0, y: y1 + th + 0.03 }] };
}

const motion = (m: Partial<ClipMotion>): ClipMotion => ({ in: 'pop', out: 'none', loop: 'none', duration: 0.35, speed: 1, ...m });

function text(start: number, dur: number, y: number, x: number, style: Partial<TextStyle>, m?: Partial<ClipMotion>): Clip {
  const c = createTextClip(start, { shadowBlur: 0, shadowOffsetY: 0, animIn: 'none', animOut: 'none', ...style }, dur);
  c.transform = { ...c.transform, x, y };
  if (m) c.motion = motion(m);
  return c;
}

/** Scale that makes a picture (fitted "contain" to the frame) fill a `box`-pixel square. */
export function pictureScale(p: Project, m: MediaItem, box: number): number {
  const { width: W, height: H } = p.settings;
  const mw = m.width ?? 1, mh = m.height ?? 1;
  const fitW = Math.min(W, (H * mw) / mh), fitH = fitW * (mh / mw);
  return box / Math.max(fitW, fitH);
}

/**
 * Where each answer button goes (x, y from the centre as fractions of the
 * frame) and how wide it is (fraction of the width), for a size and layout.
 * Kept between the picture ring above and the countdown below.
 */
/** Padding + border around the answer text, as a fraction of the frame width (at size 1). */
const BTN_EDGE = 0.05;

/** Answer size actually used: one-per-row caps it so every row fits above the countdown. */
export function answerScale(n: number, size: number, layout: 'grid' | 'list'): number {
  const s = Math.min(1.6, Math.max(0.7, size));
  if (layout !== 'list' || n <= 1) return s;
  return Math.min(s, (0.27 - 0.012 * (n - 1)) / (0.05 * n));
}

/**
 * Where each answer button goes (x, y from the centre as fractions of the
 * frame) and the text width inside it (fraction of the width). Buttons stay
 * inside the frame, between the picture ring above and the countdown below.
 */
export function answerSlots(n: number, size: number, layout: 'grid' | 'list'): { x: number; y: number; boxWidth: number }[] {
  const s = answerScale(n, size, layout);
  const btn = 0.05 * s; // button height (fraction of frame height)
  if (layout === 'list') {
    const outer = Math.min(0.9, 0.67 * s);
    const step = Math.max(btn + 0.012, Math.min(0.062 * s, (0.27 - btn) / Math.max(1, n - 1)));
    const top = 0.3 - (step * (n - 1)) / 2;
    return Array.from({ length: n }, (_, i) => ({ x: 0, y: top + i * step, boxWidth: outer - BTN_EDGE * s }));
  }
  const outer = Math.min(0.47, 0.41 * s); // whole button, padding included
  const gap = Math.max(0.012, Math.min(0.03, 0.485 - outer));
  const x = outer / 2 + gap;
  const step = Math.max(btn + 0.012, 0.075 * s);
  const rows = Math.ceil(n / 2);
  const top = 0.32 - (step * (rows - 1)) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: (i % 2 ? 1 : -1) * x, y: top + Math.floor(i / 2) * step, boxWidth: outer - BTN_EDGE * s }));
}

/**
 * Size for a round's answers: the chosen size, made a little smaller if the
 * longest answer wouldn't fit on one line (bold font ≈ 0.64 × its size per letter).
 */
export function fitAnswerScale(labels: string[], size: number, layout: 'grid' | 'list'): number {
  const longest = Math.max(1, ...labels.map((l) => [...l].length));
  let s = answerScale(labels.length, size, layout);
  while (s > 0.7) {
    const box = answerSlots(labels.length, s, layout)[0].boxWidth;
    if (longest * 0.64 * 0.04 * s <= box) break;
    s = Math.round((s - 0.05) * 100) / 100;
  }
  return Math.max(0.7, s);
}

export function roundLength(o: Pick<QuizOptions, 'thinkSeconds' | 'revealSeconds'>): number {
  return INTRO + o.thinkSeconds + o.revealSeconds;
}

/** Quizzes this long get "HALFWAY!" and "FINAL ROUND!" badges. */
export const MILESTONE_MIN_ROUNDS = 10;
/** Quizzes this long can ramp up the difficulty. */
export const RAMP_MIN_ROUNDS = 15;
/** Length of the end card. */
export const END_SCREEN_SECONDS = 5;
export type Tier = 'EASY' | 'MEDIUM' | 'HARD';

/** Is the difficulty ramp actually in use (switched on, and enough rounds)? */
export const rampOn = (o: Pick<QuizOptions, 'ramp'>, rounds: number): boolean => !!o.ramp && rounds >= RAMP_MIN_ROUNDS;

/** Where a round sits in the quiz: seconds after the first round starts, how long it thinks, how long it lasts. */
export interface RoundPlan { at: number; think: number; len: number; tier?: Tier }

/**
 * When each round starts and how long it thinks. Normally every round is the same;
 * with the ramp, the first third thinks 1 s longer (EASY), the middle third the chosen
 * time (MEDIUM) and the last third 1 s less (HARD, never under 2 s).
 */
export function roundPlan(o: Pick<QuizOptions, 'thinkSeconds' | 'revealSeconds' | 'ramp'>, n: number): RoundPlan[] {
  const ramp = rampOn(o, n);
  const plan: RoundPlan[] = [];
  let at = 0;
  for (let k = 0; k < n; k++) {
    const tier: Tier | undefined = ramp ? (k < n / 3 ? 'EASY' : k < (2 * n) / 3 ? 'MEDIUM' : 'HARD') : undefined;
    const think = tier === 'EASY' ? o.thinkSeconds + 1 : tier === 'HARD' ? Math.max(2, o.thinkSeconds - 1) : o.thinkSeconds;
    const len = INTRO + think + o.revealSeconds;
    plan.push({ at, think, len, tier });
    at += len;
  }
  return plan;
}

/** Index of the "HALFWAY!" round, or -1 (quizzes under 10 rounds have no milestones). */
export const halfwayRound = (n: number): number => (n >= MILESTONE_MIN_ROUNDS ? Math.ceil(n / 2) - 1 : -1);

export const endScreenLength = (o: Pick<QuizOptions, 'endScreen'>, rounds: number): number => (rounds && o.endScreen ? END_SCREEN_SECONDS : 0);

/** Length of the opening title card (0 when switched off). */
export function introLength(o: Pick<QuizOptions, 'intro' | 'introSeconds'>): number {
  return o.intro ? Math.max(0.5, o.introSeconds) : 0;
}

/** Whole quiz: intro + every round. */
export function quizLength(o: Pick<QuizOptions, 'thinkSeconds' | 'revealSeconds' | 'intro' | 'introSeconds' | 'endScreen' | 'ramp'>, rounds: number): number {
  if (!rounds) return 0;
  const plan = roundPlan(o, rounds);
  const last = plan[plan.length - 1];
  return introLength(o) + last.at + last.len + endScreenLength(o, rounds);
}

/** "m:ss" for YouTube chapters ("h:mm:ss" from an hour). */
export function chapterTime(sec: number): string {
  const t = Math.max(0, Math.floor(sec + 1e-6));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * YouTube chapter lines for a quiz: "0:00 Intro" (YouTube needs the first chapter at 0:00,
 * so it's added when the first round doesn't start there), then "0:09 Round 2" and so on.
 * Times are relative to the video's start. `gaps` = chapters shorter than YouTube's 10-second minimum.
 */
export function quizChapters(meta: Pick<QuizMeta, 'firstRound' | 'roundStarts' | 'roundLengths'>): { lines: string[]; tooShort: boolean } {
  const lines: string[] = [];
  if (meta.roundStarts.length && meta.roundStarts[0] > 0.01) lines.push('0:00 Intro');
  meta.roundStarts.forEach((t, k) => lines.push(`${chapterTime(t)} Round ${meta.firstRound + k}`));
  return { lines, tooShort: meta.roundLengths.some((l) => l < 10) };
}

function burstStyle(p: Project, size: number): ShapeStyle {
  return { ...defaultShape('starburst', p.settings), width: size, height: size };
}

/** The line under the intro title, or '' for none. */
export function introSubtitle(o: Pick<QuizOptions, 'introSub' | 'introText' | 'firstRound'>, rounds: number): string {
  if (o.introSub === 'custom') return o.introText.trim();
  if (o.introSub !== 'round') return '';
  return rounds > 1 ? `Rounds ${o.firstRound}–${o.firstRound + rounds - 1}` : `Round ${o.firstRound}`;
}

/** The Pokédex quiz's quote box: dark text on a white card, easy to read at a glance. */
export function quoteStyle(quote: string, W: number): Partial<TextStyle> {
  return {
    content: quote.replace(/\s+/g, ' ').trim(), fontFamily: 'Figtree', fontWeight: 800, fontSize: Math.round(W * 0.036), color: '#1b2a57', lineHeight: 1.18, align: 'center',
    background: '#ffffff', backgroundBorder: '#1b2a57', backgroundBorderWidth: 5, backgroundPadding: Math.round(W * 0.026), backgroundRadius: 26, backgroundBlock: true,
    boxWidth: 0.84, shadowColor: 'rgba(0,0,0,0.3)', shadowOffsetY: 6,
  };
}

/** A bold green pill for a name or a value at a reveal. Always one line; the letters shrink to fit. */
export function greenPillStyle(label: string, tile: number, W: number, cardX = 0, scale = 1): Partial<TextStyle> {
  return { ...revealNoteStyle(label, tile * scale, W, cardX), background: SHINY_GREEN, backgroundBorder: '#ffffff', color: '#ffffff' };
}

/**
 * Add quiz rounds to the end of a project. Returns the new project and the
 * time range the rounds occupy.
 */
export function buildQuiz(p: Project, rounds: QuizRound[], o: QuizOptions): { project: Project; start: number; end: number } {
  const { width: W } = p.settings;
  const start0 = projectDuration(p);
  const plan = roundPlan(o, rounds.length);
  const intro = introLength(o);
  const total = quizLength(o, rounds.length);
  const roundsStart = start0 + intro;
  const lastPlan = plan[plan.length - 1];
  const roundsEnd = roundsStart + (lastPlan ? lastPlan.at + lastPlan.len : 0);
  let q = p;

  // Background for the whole quiz, underneath everything.
  const bgStyle: ShapeStyle = { ...defaultShape(o.background, p.settings), fill: o.bgColour };
  if (o.background === 'speedlines') bgStyle.fill2 = lighten(o.bgColour, 0.25);
  if (o.background === 'streaks') { bgStyle.fill2 = lighten(o.bgColour, 0.3); bgStyle.color2 = darken(o.bgColour, 0.25); }
  q = addUnderlayClip(q, createShapeClip(bgStyle, start0, total));

  // Tracks, back to front (clips on one track can't overlap, so each layer gets its own).
  const names = ['Quiz burst', 'Quiz picture', 'Quiz ring', 'Answer A', 'Answer B', 'Answer C', 'Answer D', 'Right answer', 'Quiz round', 'Quiz title', 'Quiz countdown', 'Intro burst', 'Intro title', 'Intro subtitle',
    'Card A', 'Card B', 'Card C', 'Card D', 'Picture A', 'Picture B', 'Picture C', 'Picture D', 'Letter A', 'Letter B', 'Letter C', 'Letter D', 'Winner glow', 'Shiny sparkles', 'Reveal note', 'Spot 1', 'Spot 2', 'Spot 3', 'Spot 4',
    'Milestone badge', 'Tier badge', 'Quote', 'Value A', 'Value B', 'End card', 'End card title', 'End card line', 'Watermark'];
  const T = { burst: 0, picture: 1, ring: 2, answer: 3, right: 7, round: 8, title: 9, countdown: 10, introBurst: 11, introTitle: 12, introSub: 13, card: 14, variant: 18, letter: 22, glow: 26, sparkles: 27, note: 28, mark: 29, milestone: 33, tier: 34, quote: 35, value: 36, endPanel: 38, endTitle: 39, endLine: 40, watermark: 41 };
  const tracks: Track[] = names.map((n) => createTrack('visual', n));
  const put = (i: number, c: Clip) => { tracks[i].clips.push(c); };
  // The round counter ("Round 7 · …"), with pills beside it: HALFWAY! / FINAL ROUND! on long quizzes (right)
  // and the difficulty tier when the ramp is on (left). The counter's letters shrink a little to leave room.
  const counterRow = (k: number, s: number, len: number, y: number, content: string, style: Partial<TextStyle>, at: number, m: Partial<ClipMotion>) => {
    const n = rounds.length, tier = plan[k]?.tier;
    const mile = n >= MILESTONE_MIN_ROUNDS ? (k === n - 1 ? 'FINAL ROUND!' : k === halfwayRound(n) ? 'HALFWAY!' : '') : '';
    const bf = Math.round(W * 0.03), gap = W * 0.025;
    const bw = (t: string) => capsWidth(t, bf) * 1.08 + bf * 1.1;
    const reserve = Math.max(tier ? bw(tier) : 0, mile ? bw(mile) : 0);
    const base = style.fontSize ?? Math.round(W * 0.036);
    const fs = content && reserve ? Math.max(Math.round(W * 0.024), Math.min(base, Math.floor((W * 0.94 - 2 * (reserve + gap)) / Math.max(1, capsWidth(content, 1) * 0.85)))) : base;
    if (content) put(T.round, text(at, s + len - at, y, 0, { ...style, content, fontSize: fs }, m));
    const cw = content ? capsWidth(content, fs) * 0.85 : 0;
    const pill = (track: number, label: string, side: number, bg: string, color: string) => {
      const w = bw(label);
      const c = text(at, s + len - at, y, side * ((cw / 2 + gap + w / 2) / W), {
        content: label, fontFamily: 'Archivo Black', fontSize: bf, color, uppercase: true, background: bg, backgroundBorder: '#ffffff', backgroundBorderWidth: 4,
        backgroundPadding: Math.round(bf * 0.34), backgroundRadius: 999, backgroundBlock: true, singleLine: true, boxWidth: (capsWidth(label, bf) * 1.08) / W, align: 'center',
        shadowColor: 'rgba(0,0,0,0.3)', shadowOffsetY: 4,
      }, { in: 'pop', duration: 0.3 });
      c.name = label;
      put(track, c);
    };
    const TIER_COLOURS: Record<Tier, [string, string]> = { EASY: [SHINY_GREEN, '#0b2a14'], MEDIUM: ['#ffb300', '#3a2600'], HARD: ['#e53935', '#ffffff'] };
    if (tier) pill(T.tier, tier, -1, TIER_COLOURS[tier][0], TIER_COLOURS[tier][1]);
    if (mile) pill(T.milestone, mile, 1, o.accent, '#1b2a57');
  };
  const audio: Clip[] = [], swoosh: Clip[] = [], voice: Clip[] = [], cries: Clip[] = [];
  const snd = (m: MediaItem | undefined, at: number, list = audio) => { if (m) { const c = createClipFromMedia(m, at); c.name = m.name; list.push(c); } };
  const titleStyle: Partial<TextStyle> = { content: o.title, fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.098), color: o.accent, strokeColor: '#1f4fb8', strokeWidth: 9, uppercase: true, lineHeight: 1.02, shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 8 };
  // Intro → round 1 crossfade, and how long the title takes to slam in. Both shrink for very short intros (down to 0.5 s).
  const FADE = intro ? Math.min(0.45, Math.max(0.2, intro * 0.5)) : 0.45;
  const SLAM = Math.min(0.6, Math.max(0.25, intro * 0.6));

  // Spot the shiny and odd one out share the four-card layout.
  const shiny = isGridKind(o.kind), versus = isVersusKind(o.kind), single = isSingleKind(o.kind), fusion = isFusionKind(o.kind);
  // Intro: the title slams in over a starburst, holds, then crossfades into round 1.
  if (intro) {
    // Cover: phones and apps use a video's very first frame as its thumbnail, so when the
    // quiz opens the video, that frame shows the finished title card. Then the slam plays.
    const cover = start0 < 1e-6 ? 1 / p.settings.fps : 0;
    const introStyle = { ...titleStyle, fontSize: Math.round(W * 0.085) };
    // (The four-card quizzes use round 1's question as their cover instead — see below.)
    if (cover && !shiny) {
      const still = createShapeClip(burstStyle(q, W * 1.15), start0, cover);
      still.name = 'Cover starburst';
      still.motion = motion({ in: 'none' });
      put(T.introBurst, still);
      const t = text(start0, cover, 0, 0, introStyle, { in: 'none' });
      t.name = 'Cover title';
      put(T.introTitle, t);
    }
    // The slam "lands" (reaches full size) about 63% of the way through.
    const land = cover + SLAM * 0.63;
    // Line under the title ("Round 8", or your own words): pops in just after the title lands.
    const sub = introSubtitle(o, rounds.length);
    if (sub) {
      const subStyle: Partial<TextStyle> = { content: sub, fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.052), color: '#ffffff', strokeColor: '#1f4fb8', strokeWidth: 7, uppercase: true, shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 6 };
      const lines = o.title.split('\n').length, y = 0.03 + lines * 0.027; // sits just below the title, however many lines it has
      if (cover && !shiny) { const c = text(start0, cover, y, 0, subStyle, { in: 'none' }); c.name = 'Cover subtitle'; put(T.introSub, c); }
      const at = Math.max(cover, Math.min(0.55, land + 0.15, intro - 0.3));
      const c = text(start0 + at, intro + FADE - at, y, 0, subStyle, { in: 'pop', out: 'fade', duration: Math.min(0.3, FADE) });
      c.name = 'Intro subtitle';
      put(T.introSub, c);
    }
    const burst = createShapeClip(burstStyle(q, W * 1.15), start0 + cover, intro + FADE - cover);
    burst.name = 'Intro starburst';
    burst.motion = motion({ in: 'zoom', out: 'fade', duration: FADE });
    put(T.introBurst, burst);
    put(T.introTitle, text(start0 + cover, intro + FADE - cover, 0, 0, introStyle, { in: 'slam', out: 'fade', duration: SLAM }));
    snd(o.sounds.introVoice, start0 + (o.sounds.sting ? land + 0.02 : Math.min(0.1, land)), voice); // with the sting, the shout comes on the hit
    snd(o.sounds.boom, start0 + land); // as the title lands
    // The sting builds for 0.38 s, then hits as the title lands; with a very short intro its build-up is shortened.
    if (o.sounds.sting) {
      const at = start0 + land - STING_HIT;
      const c = createClipFromMedia(o.sounds.sting, Math.max(start0, at));
      c.name = o.sounds.sting.name;
      if (at < start0) { c.sourceIn = start0 - at; c.duration = Math.max(0.1, c.duration - c.sourceIn); }
      audio.push(c);
    }
  }
  // Starburst behind the picture for every round.
  if (o.burst && rounds.length && !shiny && !versus && !single && !fusion) {
    const b = createShapeClip(burstStyle(q, W * 0.98), roundsStart, roundsEnd - roundsStart);
    b.transform = { ...b.transform, y: -0.02 };
    b.motion = motion({ in: intro ? 'fade' : 'zoom', duration: intro ? FADE : 0.35 });
    put(T.burst, b);
  }

  // Four-card quizzes' cover (the video's first frame, used as its thumbnail): round 1's
  // question with everything in place — the title sharp at the top and all four cards
  // and A–D buttons fully shown. One frame, then the intro plays.
  // (Without an intro there's no need: round 1 is already fully on screen from the first frame.)
  const shinyCover = shiny && intro && start0 < 1e-6 ? 1 / p.settings.fps : 0;
  if (shiny) rounds.forEach((r, k) => {
    const s = roundsStart + plan[k].at, len = plan[k].len, think = plan[k].think, thinkEnd = s + INTRO + think, H = p.settings.height;
    const L = shinyLayout(W, H, o.kind === 'dex'), navy = '#1b2a57';
    const firstIn: Partial<ClipMotion> = intro ? { in: 'fade', duration: FADE } : { in: 'slam', duration: 0.7 };
    const shinyTitle = { ...titleStyle, fontSize: Math.round(W * 0.085) };
    // "Round 3", plus the question where the title doesn't say it ("Only one is drawn right").
    const hint = QUIZ_HINTS[o.kind ?? 'guess'];
    const roundText = [o.showRound ? `Round ${o.firstRound + k}` : '', hint ?? ''].filter(Boolean).join(' · ');
    const roundStyle: Partial<TextStyle> = { content: roundText, fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.036), color: '#ffffff', strokeColor: '#1f4fb8', strokeWidth: 5, boxWidth: 0.92 };
    const cardStyle: ShapeStyle = { ...defaultShape('rect'), width: L.tile, height: L.tile, radius: L.tile * 0.1, fill: '#ffffff', fill2: '#dfeaff', stroke: navy, strokeWidth: 7, shadow: 10 };
    const badgeStyle = (i: number): Partial<TextStyle> => ({ content: 'ABCD'[i], fontFamily: 'Archivo Black', fontSize: Math.round(L.tile * 0.13), color: navy, background: o.accent, backgroundBorder: navy, backgroundBorderWidth: 5, backgroundPadding: Math.round(L.tile * 0.035), backgroundRadius: Math.round(L.tile * 0.05), backgroundFull: true, boxWidth: (L.tile * 0.11) / W, align: 'center' });
    const buttonStyle = (i: number): Partial<TextStyle> => ({ content: 'ABCD'[i], fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.055), color: navy, background: '#ffffff', backgroundBorder: navy, backgroundBorderWidth: 5, backgroundPadding: 20, backgroundRadius: 28, backgroundFull: true, boxWidth: L.btnWidth - BTN_EDGE, align: 'center' });
    const badgeAt = (i: number) => ({ x: L.tiles[i].x - (L.tile * 0.36) / W, y: L.tiles[i].y - (L.tile * 0.36) / H });
    const variants = (r.variants ?? []).slice(0, 4);
    // No intro: round 1 opens with the whole grid already in place — title, cards, pictures,
    // letters and buttons all on the very first frame (no pop-in), so viewers see all four straight away.
    const instant = k === 0 && !intro;
    const appear = (m: Partial<ClipMotion>): Partial<ClipMotion> => (instant ? { in: 'none' } : m);
    if (k === 0 && shinyCover) {
      const still: Partial<ClipMotion> = { in: 'none' };
      const named = (c: Clip, n: string) => { c.name = n; return c; };
      put(T.title, named(text(start0, shinyCover, -0.37, 0, shinyTitle, still), 'Cover title'));
      if (o.kind === 'dex' && r.quote) put(T.quote, named(text(start0, shinyCover, QUOTE_Y, 0, quoteStyle(r.quote, W), still), 'Cover quote'));
      if (roundText) put(T.round, named(text(start0, shinyCover, -0.298, 0, roundStyle, still), 'Cover round'));
      variants.forEach((m, i) => {
        const { x, y } = L.tiles[i];
        const card = createShapeClip(cardStyle, start0, shinyCover);
        card.name = `Cover card ${'ABCD'[i]}`;
        card.transform = { ...card.transform, x, y };
        card.motion = motion(still);
        put(T.card + i, card);
        const pic = createClipFromMedia(m, start0);
        pic.duration = shinyCover;
        pic.fit = 'contain';
        pic.name = `Cover picture ${'ABCD'[i]}`;
        pic.transform = { ...pic.transform, x, y, scale: pictureScale(q, m, L.tile * 0.8) };
        put(T.variant + i, pic);
        put(T.letter + i, named(text(start0, shinyCover, badgeAt(i).y, badgeAt(i).x, badgeStyle(i), still), `Cover letter ${'ABCD'[i]}`));
        put(T.answer + i, named(text(start0, shinyCover, L.buttons[i].y, L.buttons[i].x, buttonStyle(i), still), `Cover button ${'ABCD'[i]}`));
      });
    }
    put(T.title, text(s, len, -0.37, 0, shinyTitle, appear(k === 0 ? firstIn : { in: 'pop', duration: 0.35 })));
    const rs = instant ? s : s + 0.15;
    counterRow(k, s, len, -0.298, roundText, roundStyle, rs, appear({ in: 'fade' }));
    if (o.kind === 'dex' && r.quote) put(T.quote, text(rs, s + len - rs, QUOTE_Y, 0, quoteStyle(r.quote, W), appear({ in: 'fade' })));
    // At the reveal the three wrong ones fade back so the winner stands out.
    // (Detail detective fades them less, so the circled mistakes can still be seen.)
    const faded = o.kind === 'detail' ? 0.6 : 0.3;
    const dim = (c: Clip, wrong: boolean) => { if (wrong) c.keyframes = { ...c.keyframes, opacity: [{ t: 0, v: 1, ease: 'hold' }, { t: thinkEnd - c.start, v: 1, ease: 'easeOut' }, { t: thinkEnd - c.start + 0.4, v: faded, ease: 'linear' }] }; return c; };
    let spot = 0;
    variants.forEach((m, i) => {
      // Cards pop in one after another (or are simply there, when round 1 opens the video).
      const { x, y } = L.tiles[i], wrong = i !== r.correct, at = instant ? s : s + 0.25 + i * 0.1;
      const card = createShapeClip(cardStyle, at, s + len - at);
      card.name = `Card ${'ABCD'[i]}`;
      card.transform = { ...card.transform, x, y };
      card.motion = motion(appear({ in: 'pop' }));
      put(T.card + i, dim(card, wrong));
      const pic = createClipFromMedia(m, instant ? s : at + 0.08);
      pic.duration = s + len - pic.start;
      pic.fit = 'contain';
      pic.transform = { ...pic.transform, x, y, scale: pictureScale(q, m, L.tile * 0.8) };
      pic.motion = motion(appear({ in: 'pop' }));
      put(T.variant + i, dim(pic, wrong));
      // Letter badge on the card's top-left corner.
      const ba = instant ? s : at + 0.12;
      const badge = text(ba, s + len - ba, badgeAt(i).y, badgeAt(i).x, badgeStyle(i), appear({ in: 'pop' }));
      put(T.letter + i, dim(badge, wrong));
      // Answer buttons: plain A–D; the right one turns solid green with white text.
      const b = L.buttons[i], bs = instant ? s : s + 0.6 + i * 0.08;
      const base = buttonStyle(i);
      const end = wrong ? s + len : thinkEnd + 0.2;
      put(T.answer + i, dim(text(bs, end - bs, b.y, b.x, base, appear({ in: 'pop' })), wrong));
      if (!wrong) {
        put(T.right, text(thinkEnd, s + len - thinkEnd, b.y, b.x, { ...base, background: SHINY_GREEN, backgroundBorder: '#ffffff', color: '#ffffff' }, { in: 'pop', loop: 'pulse', speed: 0.8 }));
        const glow = createShapeClip({ ...defaultShape('rect'), width: L.tile, height: L.tile, radius: L.tile * 0.1, fill: 'transparent', stroke: SHINY_GREEN, strokeWidth: 16, glow: 34, glowColor: SHINY_GREEN }, thinkEnd, s + len - thinkEnd);
        glow.name = ({ odd: 'Odd one out glow', fake: 'Fake glow', detail: 'Real one glow' } as Record<string, string>)[o.kind ?? ''] ?? 'Shiny glow';
        glow.transform = { ...glow.transform, x, y };
        glow.motion = motion({ in: 'pop', loop: 'pulse', speed: 0.8 });
        put(T.glow, glow);
        if (o.kind === 'shiny') {
          const sp = createShapeClip({ ...defaultShape('sparkles'), width: L.tile * 1.3, height: L.tile * 1.3 }, thinkEnd, s + len - thinkEnd);
          sp.name = 'Shiny sparkles';
          sp.transform = { ...sp.transform, x, y };
          sp.motion = motion({ in: 'fade', duration: 0.2 });
          put(T.sparkles, sp);
        }
        // The reveal note, as a label across the bottom edge of the winning card.
        const note = (r.note ?? '').trim();
        if (note) {
          const at = thinkEnd + 0.15;
          const label = text(at, s + len - at, y + (L.tile * 0.5) / H, x, revealNoteStyle(note, L.tile, W, x), { in: 'pop', duration: 0.35 });
          label.name = 'Reveal note';
          put(T.note, label);
        }
      }
      // Detail detective: circle each wrong picture's mistake (on top, not faded).
      const mark = wrong ? r.marks?.[i] : null;
      if (mark && spot < 4) {
        const mw = m.width ?? 1, mh = m.height ?? 1, box = L.tile * 0.8;
        const dw = (box * mw) / Math.max(mw, mh), dh = (box * mh) / Math.max(mw, mh);
        const at = thinkEnd + 0.3 + spot * 0.15;
        const ring = createShapeClip({ ...defaultShape('ellipse'), width: Math.max(L.tile * 0.14, mark.w * dw + 18), height: Math.max(L.tile * 0.14, mark.h * dh + 18), stroke: '#ff2d55', strokeWidth: 9, glow: 10, glowColor: '#ffffff' }, at, s + len - at);
        ring.name = `Mistake ${'ABCD'[i]}`;
        ring.transform = { ...ring.transform, x: x + ((mark.x + mark.w / 2 - 0.5) * dw) / W, y: y + ((mark.y + mark.h / 2 - 0.5) * dh) / H };
        ring.motion = motion({ in: 'pop', loop: 'pulse', speed: 0.7, duration: 0.3 });
        put(T.mark + spot, ring);
        spot++;
      }
    });
    if (o.countdown !== 'none') {
      const cd = createShapeClip(o.countdown === 'bar'
        ? { ...defaultShape('countdown'), countStyle: 'bar', width: W * 0.74, height: 36, radius: 18, fill: 'rgba(0,0,0,0.35)', stroke: o.accent }
        : { ...defaultShape('countdown'), width: W * 0.16, height: W * 0.16, stroke: o.accent }, s + INTRO, think);
      cd.transform = { ...cd.transform, y: o.countdown === 'bar' ? 0.385 : 0.4 };
      cd.motion = motion({ in: 'fade', out: 'fade', duration: 0.2 });
      put(T.countdown, cd);
    }
    snd(o.sounds.whoosh, s, swoosh);
    for (let i = 0; i < Math.floor(think); i++) snd(i % 2 && o.sounds.tock ? o.sounds.tock : o.sounds.tick, s + INTRO + i);
    snd(o.kind === 'shiny' ? o.sounds.sparkle ?? o.sounds.ding : o.sounds.ding, thinkEnd);
    // Guess the cry: the cry plays near the start of the round, and once more halfway through the countdown.
    if (r.audio) {
      const again = s + INTRO + think / 2, first = s + 0.45;
      const c1 = createClipFromMedia(r.audio, first);
      c1.name = `Cry ${o.firstRound + k}`;
      c1.duration = Math.min(c1.duration, again - first - 0.05);
      const c2 = createClipFromMedia(r.audio, again);
      c2.name = `Cry ${o.firstRound + k} again`;
      c2.duration = Math.min(c2.duration, s + len - again);
      cries.push(c1, c2);
    }
  });

  // Higher or lower: two big cards, one stat; the winner glows green and both values are shown.
  if (versus) rounds.forEach((r, k) => {
    const s = roundsStart + plan[k].at, len = plan[k].len, think = plan[k].think, thinkEnd = s + INTRO + think, H = p.settings.height;
    const L = versusLayout(W, H), navy = '#1b2a57';
    const firstIn: Partial<ClipMotion> = intro ? { in: 'fade', duration: FADE } : { in: 'slam', duration: 0.7 };
    const variants = (r.variants ?? []).slice(0, 2);
    const bs = Math.round(W * (L.wide ? 0.04 : 0.062));
    const banner: Partial<TextStyle> = {
      content: (r.question ?? o.title).replace(/\s+/g, ' ').trim(), fontFamily: 'Archivo Black', fontSize: bs, color: navy, uppercase: true, background: o.accent, backgroundBorder: navy, backgroundBorderWidth: 6,
      backgroundPadding: Math.round(bs * 0.4), backgroundRadius: 44, backgroundBlock: true, singleLine: true, boxWidth: 0.82, align: 'center', shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 7,
    };
    put(T.title, text(s, len, L.wide ? -0.4 : -0.355, 0, banner, k === 0 ? firstIn : { in: 'pop', duration: 0.35 }));
    counterRow(k, s, len, L.wide ? -0.3 : -0.285, o.showRound ? `Round ${o.firstRound + k}` : '', { fontFamily: 'Archivo Black', fontSize: Math.round(W * (L.wide ? 0.02 : 0.04)), color: '#ffffff', strokeColor: '#1f4fb8', strokeWidth: 5 }, s + 0.15, { in: 'fade' });
    const cardStyle: ShapeStyle = { ...defaultShape('rect'), width: L.tile, height: L.tile, radius: L.tile * 0.1, fill: '#ffffff', fill2: '#dfeaff', stroke: navy, strokeWidth: 8, shadow: 12 };
    const faded = 0.3;
    const dim = (c: Clip, wrong: boolean) => { if (wrong) c.keyframes = { ...c.keyframes, opacity: [{ t: 0, v: 1, ease: 'hold' }, { t: thinkEnd - c.start, v: 1, ease: 'easeOut' }, { t: thinkEnd - c.start + 0.4, v: faded, ease: 'linear' }] }; return c; };
    variants.forEach((m, i) => {
      const { x, y } = L.tiles[i], wrong = i !== r.correct, at = s + 0.25 + i * 0.12;
      const card = createShapeClip(cardStyle, at, s + len - at);
      card.name = `Card ${'AB'[i]}`;
      card.transform = { ...card.transform, x, y };
      card.motion = motion({ in: 'pop' });
      put(T.card + i, dim(card, wrong));
      const pic = createClipFromMedia(m, at + 0.08);
      pic.duration = s + len - pic.start;
      pic.fit = 'contain';
      pic.transform = { ...pic.transform, x, y, scale: pictureScale(q, m, L.tile * 0.8) };
      pic.motion = motion({ in: 'pop' });
      put(T.variant + i, dim(pic, wrong));
      const ba = at + 0.12;
      const bx = x - (L.tile * 0.36) / W, by = y - (L.tile * 0.36) / H;
      const badge = text(ba, s + len - ba, by, bx, { content: 'AB'[i], fontFamily: 'Archivo Black', fontSize: Math.round(L.tile * 0.16), color: navy, background: o.accent, backgroundBorder: navy, backgroundBorderWidth: 6, backgroundPadding: Math.round(L.tile * 0.04), backgroundRadius: Math.round(L.tile * 0.06), backgroundFull: true, boxWidth: (L.tile * 0.13) / W, align: 'center' }, { in: 'pop' });
      put(T.letter + i, dim(badge, wrong));
      if (!wrong) {
        const glow = createShapeClip({ ...defaultShape('rect'), width: L.tile, height: L.tile, radius: L.tile * 0.1, fill: 'transparent', stroke: SHINY_GREEN, strokeWidth: 16, glow: 34, glowColor: SHINY_GREEN }, thinkEnd, s + len - thinkEnd);
        glow.name = 'Winner glow';
        glow.transform = { ...glow.transform, x, y };
        glow.motion = motion({ in: 'pop', loop: 'pulse', speed: 0.8 });
        put(T.glow, glow);
      }
      // Both values at the reveal: green for the winner, navy for the other (neither fades).
      const value = (r.values?.[i] ?? '').trim();
      if (value) {
        const at2 = thinkEnd + 0.15 + (wrong ? 0.12 : 0);
        const st = wrong ? revealNoteStyle(value, L.tile, W, x) : greenPillStyle(value, L.tile, W, x);
        const lab = text(at2, s + len - at2, y + (L.tile * 0.5) / H, x, { ...st, fontSize: Math.round((st.fontSize ?? 20) * 1.25), uppercase: false }, { in: 'pop', duration: 0.35 });
        lab.name = `Value ${'AB'[i]}`;
        put(T.value + i, lab);
      }
    });
    if (o.countdown !== 'none') {
      const cd = createShapeClip(o.countdown === 'bar'
        ? { ...defaultShape('countdown'), countStyle: 'bar', width: W * 0.74, height: 36, radius: 18, fill: 'rgba(0,0,0,0.35)', stroke: o.accent }
        : { ...defaultShape('countdown'), width: W * 0.16, height: W * 0.16, stroke: o.accent }, s + INTRO, think);
      cd.transform = { ...cd.transform, y: L.countdownY };
      cd.motion = motion({ in: 'fade', out: 'fade', duration: 0.2 });
      put(T.countdown, cd);
    }
    snd(o.sounds.whoosh, s, swoosh);
    for (let i = 0; i < Math.floor(think); i++) snd(i % 2 && o.sounds.tock ? o.sounds.tock : o.sounds.tick, s + INTRO + i);
    snd(o.sounds.ding, thinkEnd);
  });

  // Zoom-out / pixel reveal: one big card that sharpens over the whole countdown, then the name in a green pill.
  if (single) rounds.forEach((r, k) => {
    const s = roundsStart + plan[k].at, len = plan[k].len, think = plan[k].think, thinkEnd = s + INTRO + think, H = p.settings.height;
    const wide = W > H * 1.2, navy = '#1b2a57';
    const box = Math.floor(wide ? Math.min(H * 0.58, W * 0.45) : W * 0.78), cy = wide ? 0.03 : 0;
    const firstIn: Partial<ClipMotion> = intro ? { in: 'fade', duration: FADE } : { in: 'slam', duration: 0.7 };
    put(T.title, text(s, len, -0.345, 0, titleStyle, k === 0 ? firstIn : { in: 'pop', duration: 0.35 }));
    counterRow(k, s, len, -0.255, o.showRound ? `Round ${o.firstRound + k}` : '', { fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.04), color: o.accent, strokeColor: '#1f4fb8', strokeWidth: 5 }, s + 0.15, { in: 'fade' });
    const card = createShapeClip({ ...defaultShape('rect'), width: box, height: box, radius: box * 0.07, fill: '#ffffff', fill2: '#dfeaff', stroke: navy, strokeWidth: 9, shadow: 14 }, s + 0.2, len - 0.2);
    card.name = 'Card';
    card.transform = { ...card.transform, y: cy };
    card.motion = motion({ in: 'pop' });
    put(T.card, card);
    const m = r.picture;
    const full = pictureScale(q, m, box * 0.86);
    const picStart = s + 0.35, dur = thinkEnd - picStart;
    const pic = createClipFromMedia(m, picStart);
    pic.duration = dur;
    pic.fit = 'contain';
    pic.name = o.zoomStyle === 'pixel' ? 'Pixel reveal' : 'Zoom out';
    pic.transform = { ...pic.transform, y: cy, scale: full };
    pic.motion = motion({ in: 'pop' });
    if (o.zoomStyle === 'pixel') {
      // Heavily blocky at first, sharpening smoothly until the timer runs out.
      const fx = createEffect('pixelate', { size: 72 });
      pic.effects = [fx];
      pic.keyframes = { [`fx.${fx.id}.size`]: [{ t: 0, v: 72, ease: 'hold' }, { t: 0.4, v: 72, ease: 'easeIn' }, { t: dur, v: 2, ease: 'linear' }] };
    } else {
      // Starts ~4.5× in on a solid part of the picture, pulls back to the whole picture as the timer runs out.
      const crop = zoomCrop(m, r.focus ?? { x: 0.5, y: 0.5 }, ZOOMOUT_START);
      // A square crop is fitted to the frame's short side at scale 1, so this scale makes it fill the card.
      const close = (box * 0.86) / Math.min(W, H);
      const ramp = (from: number, to: number) => [{ t: 0, v: from, ease: 'hold' as const }, { t: 0.4, v: from, ease: 'easeInOut' as const }, { t: dur, v: to, ease: 'linear' as const }];
      pic.transform = { ...pic.transform, scale: close, crop };
      pic.keyframes = { scale: ramp(close, full), 'crop.left': ramp(crop.left, 0), 'crop.top': ramp(crop.top, 0), 'crop.right': ramp(crop.right, 0), 'crop.bottom': ramp(crop.bottom, 0) };
    }
    put(T.variant, pic); // above the card
    // From the reveal: the whole picture, perfectly clear.
    const clear = createClipFromMedia(m, thinkEnd);
    clear.duration = s + len - thinkEnd;
    clear.fit = 'contain';
    clear.name = 'Clear picture';
    clear.transform = { ...clear.transform, y: cy, scale: full };
    put(T.variant, clear);
    const glow = createShapeClip({ ...defaultShape('rect'), width: box, height: box, radius: box * 0.07, fill: 'transparent', stroke: SHINY_GREEN, strokeWidth: 16, glow: 34, glowColor: SHINY_GREEN }, thinkEnd, s + len - thinkEnd);
    glow.name = 'Winner glow';
    glow.transform = { ...glow.transform, y: cy };
    glow.motion = motion({ in: 'pop', loop: 'pulse', speed: 0.8 });
    put(T.glow, glow);
    const name = (r.note ?? '').trim();
    if (name) {
      const at = thinkEnd + 0.1;
      const label = text(at, s + len - at, cy + (box * 0.5) / H + 0.055, 0, greenPillStyle(name, box, W, 0, 1.3), { in: 'pop', duration: 0.35 });
      label.name = 'Name';
      put(T.note, label);
    }
    if (o.countdown !== 'none') {
      const cd = createShapeClip(o.countdown === 'bar'
        ? { ...defaultShape('countdown'), countStyle: 'bar', width: W * 0.74, height: 36, radius: 18, fill: 'rgba(0,0,0,0.35)', stroke: o.accent }
        : { ...defaultShape('countdown'), width: W * 0.16, height: W * 0.16, stroke: o.accent }, s + INTRO, think);
      cd.transform = { ...cd.transform, y: wide ? 0.43 : 0.445 };
      cd.motion = motion({ in: 'fade', out: 'fade', duration: 0.2 });
      put(T.countdown, cd);
    }
    snd(o.sounds.whoosh, s, swoosh);
    for (let i = 0; i < Math.floor(think); i++) snd(i % 2 && o.sounds.tock ? o.sounds.tock : o.sounds.tick, s + INTRO + i);
    snd(o.sounds.ding, thinkEnd);
  });


  // Guess the fusion: the fused sprite on one big card while the timer ticks; at the reveal the card shrinks up and
  // the two originals pop in underneath with a "+" between, then a green pill names them both.
  if (fusion) rounds.forEach((r, k) => {
    const s = roundsStart + plan[k].at, len = plan[k].len, think = plan[k].think, thinkEnd = s + INTRO + think, H = p.settings.height;
    const L = fusionLayout(W, H), navy = '#1b2a57', end = s + len;
    const MOVE = 0.5; // how long the card takes to slide up and shrink
    const firstIn: Partial<ClipMotion> = intro ? { in: 'fade', duration: FADE } : { in: 'slam', duration: 0.7 };
    // On a wide video the title would fill the frame's height, so its letters shrink to leave the card room.
    put(T.title, text(s, len, -0.345, 0, L.wide ? { ...titleStyle, fontSize: fusionTitleSize(o.title, W, H, titleStyle.fontSize ?? 0) } : titleStyle, k === 0 ? firstIn : { in: 'pop', duration: 0.35 }));
    counterRow(k, s, len, -0.255, o.showRound ? `Round ${o.firstRound + k}` : '', { fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.04), color: o.accent, strokeColor: '#1f4fb8', strokeWidth: 5 }, s + 0.15, { in: 'fade' });
    // Shrinking: the card and the sprite scale by the same factor and slide to the same place.
    const shrink = L.card / L.box;
    const slide = (clip: Clip, scale: number) => {
      const t0 = thinkEnd - clip.start;
      clip.keyframes = {
        ...clip.keyframes,
        y: [{ t: 0, v: L.qy, ease: 'hold' }, { t: t0, v: L.qy, ease: 'easeInOut' }, { t: t0 + MOVE, v: L.cardY, ease: 'linear' }],
        scale: [{ t: 0, v: scale, ease: 'hold' }, { t: t0, v: scale, ease: 'easeInOut' }, { t: t0 + MOVE, v: scale * shrink, ease: 'linear' }],
      };
    };
    const cardStyle: ShapeStyle = { ...defaultShape('rect'), width: L.box, height: L.box, radius: L.box * 0.07, fill: '#ffffff', fill2: '#dfeaff', stroke: navy, strokeWidth: 9, shadow: 14 };
    const card = createShapeClip(cardStyle, s + 0.2, len - 0.2);
    card.name = 'Fusion card';
    card.transform = { ...card.transform, y: L.qy };
    card.motion = motion({ in: 'pop' });
    slide(card, card.transform.scale);
    put(T.card, card);
    const m = r.picture;
    const pic = createClipFromMedia(m, s + 0.35);
    pic.duration = end - pic.start;
    pic.fit = 'contain';
    pic.crisp = true; // pixel art: hard edges, never smoothed
    pic.name = 'Fusion';
    const full = pictureScale(q, m, L.box * 0.9);
    pic.transform = { ...pic.transform, y: L.qy, scale: full };
    pic.motion = motion({ in: 'pop' });
    slide(pic, full);
    put(T.variant, pic);
    // The two originals, side by side, with a bold "+" between them.
    const parts = (r.variants ?? []).slice(0, 2);
    const at = thinkEnd + MOVE * 0.6;
    parts.forEach((pm, i) => {
      const { x, y } = L.tiles[i], t = at + i * 0.15;
      const tileCard = createShapeClip({ ...cardStyle, width: L.tile, height: L.tile, radius: L.tile * 0.1, strokeWidth: 8, shadow: 12 }, t, end - t);
      tileCard.name = i ? 'Body card' : 'Head card';
      tileCard.transform = { ...tileCard.transform, x, y };
      tileCard.motion = motion({ in: 'pop' });
      put(T.card + 1 + i, tileCard);
      const tp = createClipFromMedia(pm, t + 0.06);
      tp.duration = end - tp.start;
      tp.fit = 'contain';
      tp.name = i ? 'Body Pokémon' : 'Head Pokémon';
      tp.transform = { ...tp.transform, x, y, scale: pictureScale(q, pm, L.tile * 0.86) };
      tp.motion = motion({ in: 'pop' });
      put(T.variant + 1 + i, tp);
    });
    if (parts.length === 2) {
      const ps = Math.round(L.tile * 0.38), tp = at + 0.1;
      const plus = text(tp, end - tp, L.plus.y, L.plus.x, {
        content: '+', fontFamily: 'Archivo Black', fontSize: ps, color: o.accent, strokeColor: navy, strokeWidth: Math.round(ps * 0.16),
        shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 6, align: 'center', singleLine: true, boxWidth: (ps * 1.4) / W,
      }, { in: 'pop', duration: 0.3 });
      plus.name = 'Plus';
      put(T.letter, plus);
    }
    // Both names, one line, green.
    const name = (r.note ?? '').trim();
    if (name) {
      const tn = at + 0.35;
      const label = text(tn, end - tn, L.pillY, 0, fusionPillStyle(name, L, W), { in: 'pop', duration: 0.35 });
      label.name = 'Names';
      put(T.note, label);
    }
    if (o.countdown !== 'none') {
      const cd = createShapeClip(o.countdown === 'bar'
        ? { ...defaultShape('countdown'), countStyle: 'bar', width: W * 0.74, height: 36, radius: 18, fill: 'rgba(0,0,0,0.35)', stroke: o.accent }
        : { ...defaultShape('countdown'), width: W * 0.16, height: W * 0.16, stroke: o.accent }, s + INTRO, think);
      cd.transform = { ...cd.transform, y: L.countdownY };
      cd.motion = motion({ in: 'fade', out: 'fade', duration: 0.2 });
      put(T.countdown, cd);
    }
    snd(o.sounds.whoosh, s, swoosh);
    for (let i = 0; i < Math.floor(think); i++) snd(i % 2 && o.sounds.tock ? o.sounds.tock : o.sounds.tick, s + INTRO + i);
    snd(o.sounds.ding, thinkEnd);
  });

  if (!shiny && !versus && !single && !fusion) rounds.forEach((r, k) => {
    const s = roundsStart + plan[k].at, len = plan[k].len, think = plan[k].think;
    const thinkEnd = s + INTRO + think;
    // Titles
    const firstIn: Partial<ClipMotion> = intro ? { in: 'fade', duration: FADE } : { in: 'slam', duration: 0.7 };
    put(T.title, text(s, len, -0.345, 0, titleStyle, k === 0 ? firstIn : { in: 'pop', duration: 0.35 }));
    counterRow(k, s, len, -0.255, o.showRound ? `Round ${o.firstRound + k}` : '', { fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.04), color: o.accent, strokeColor: '#1f4fb8', strokeWidth: 5 }, s + 0.15, { in: 'fade' });
    // Ring + picture
    const ring = createShapeClip({ ...defaultShape('ellipse'), width: W * 0.6, height: W * 0.6, fill: 'rgba(255,255,255,0.08)', stroke: '#ffffff', strokeWidth: 10, glow: 36, glowColor: '#9fdcff' }, s + 0.2, len - 0.2);
    ring.transform = { ...ring.transform, y: -0.02 };
    ring.motion = motion({ in: 'zoom', loop: 'pulse', speed: 0.5 });
    if (o.burst) ring.shape = { ...ring.shape!, fill: 'rgba(255,255,255,0.12)' };
    put(T.ring, ring);
    const pic = createClipFromMedia(r.picture, s + 0.35);
    pic.duration = len - 0.35;
    pic.fit = 'contain';
    pic.transform = { ...pic.transform, y: -0.02, scale: pictureScale(q, r.picture, W * 0.5) };
    pic.motion = motion({ in: 'pop' });
    const revealAt = thinkEnd - pic.start; // clip-local
    if (o.hide === 'zoom') zoomReveal(pic, q, r, r.zoom ?? o.zoom, revealAt);
    const hide = o.hide === 'zoom' ? null : hideEffect(o.hide);
    if (hide) {
      pic.effects = [hide.fx];
      pic.keyframes = { [`fx.${hide.fx.id}.${hide.param}`]: [
        { t: 0, v: hide.from, ease: 'hold' }, { t: revealAt, v: hide.from, ease: 'easeOut' }, { t: revealAt + 0.45, v: hide.to, ease: 'linear' },
      ] };
    }
    put(T.picture, pic);
    // Answers + the right one turning green at the reveal
    const n = Math.min(4, r.answers.length);
    const sz = fitAnswerScale(r.answers.slice(0, n).map((a, i) => `${LETTERS[i]} ${a}`), o.answerSize ?? 1, o.answerLayout ?? 'grid');
    const slots = answerSlots(n, sz, o.answerLayout ?? 'grid');
    for (let i = 0; i < n; i++) {
      const { x, y, boxWidth } = slots[i];
      const label = `{${o.accent}|${LETTERS[i]}} ${r.answers[i]}`;
      const base: Partial<TextStyle> = { content: label, fontFamily: 'Archivo Black', fontSize: Math.round(W * 0.04 * sz), color: '#1b2a57', background: '#ffffff', backgroundBorder: '#1b2a57', backgroundBorderWidth: Math.round(5 * sz), backgroundPadding: Math.round(22 * sz), backgroundRadius: Math.round(28 * sz), backgroundFull: true, boxWidth, align: 'center' };
      const start = s + 0.45 + i * 0.08;
      // The right answer's white button hides once the green one has popped over it,
      // so it never peeks out while the green one pulses.
      const end = i === r.correct ? thinkEnd + 0.2 : s + len;
      put(T.answer + i, text(start, end - start, y, x, base, { in: 'pop' }));
      if (i === r.correct) put(T.right, text(thinkEnd, s + len - thinkEnd, y, x, { ...base, background: '#3ddc84', content: `{#0b5d2e|${LETTERS[i]}} ${r.answers[i]}`, color: '#0b3d20' }, { in: 'pop', loop: 'pulse', speed: 0.8 }));
    }
    // Countdown while you think
    if (o.countdown !== 'none') {
      const cd = createShapeClip(o.countdown === 'bar'
        ? { ...defaultShape('countdown'), countStyle: 'bar', width: W * 0.74, height: 36, radius: 18, fill: 'rgba(0,0,0,0.35)', stroke: o.accent }
        : { ...defaultShape('countdown'), width: W * 0.2, height: W * 0.2, stroke: o.accent }, s + INTRO, think);
      cd.transform = { ...cd.transform, y: o.countdown === 'bar' ? 0.445 : 0.435 };
      cd.motion = motion({ in: 'fade', out: 'fade', duration: 0.2 });
      put(T.countdown, cd);
    }
    // Sounds
    snd(o.sounds.whoosh, s, swoosh);
    // Tick-tock (alternating) once a second while you think.
    for (let i = 0; i < Math.floor(think); i++) snd(i % 2 && o.sounds.tock ? o.sounds.tock : o.sounds.tick, s + INTRO + i);
    snd(o.sounds.ding, thinkEnd);
  });

  // End card: "WHAT WAS YOUR SCORE?" in a panel in the middle, so the left and right stay clear for
  // YouTube's end-screen video and subscribe elements (the panel is only as wide as the middle 40% on wide videos).
  const endLen = endScreenLength(o, rounds.length);
  if (endLen) {
    const Hh = p.settings.height, wide = W > Hh * 1.2;
    const panelW = wide ? W * 0.4 : W * 0.86, panelH = wide ? Hh * 0.5 : Hh * 0.28, inner = panelW * 0.86;
    const panel = createShapeClip({ ...defaultShape('rect'), width: panelW, height: panelH, radius: 44, fill: 'rgba(27,42,87,0.9)', stroke: '#ffffff', strokeWidth: 8, shadow: 14 }, roundsEnd, endLen);
    panel.name = 'End card';
    panel.motion = motion({ in: 'pop', duration: 0.4 });
    put(T.endPanel, panel);
    const bigSize = Math.floor(Math.min((inner * 0.96) / capsWidth('YOUR SCORE?', 1), panelH * 0.21));
    const head = text(roundsEnd + 0.1, endLen - 0.1, -(panelH * 0.16) / Hh, 0, {
      content: 'WHAT WAS\nYOUR SCORE?', fontFamily: 'Archivo Black', fontSize: bigSize, color: '#ffffff', uppercase: true, lineHeight: 1.04, align: 'center',
      strokeColor: '#1f4fb8', strokeWidth: Math.round(bigSize * 0.09), boxWidth: inner / W, shadowColor: 'rgba(0,0,0,0.35)', shadowOffsetY: 6,
    }, { in: 'pop', duration: 0.35 });
    head.name = 'End card title';
    put(T.endTitle, head);
    const lineSize = Math.floor(Math.min(bigSize * 0.8, (inner * 0.96) / (capsWidth('COMMENT BELOW', 1) + 1.1)));
    const line = text(roundsEnd + 0.35, endLen - 0.35, (panelH * 0.3) / Hh, 0, {
      content: 'COMMENT BELOW 👇', fontFamily: 'Archivo Black', fontSize: lineSize, color: o.accent, uppercase: true, align: 'center', singleLine: true,
      strokeColor: '#1b2a57', strokeWidth: Math.round(lineSize * 0.1), boxWidth: inner / W,
    }, { in: 'pop', duration: 0.35 });
    line.name = 'End card line';
    put(T.endLine, line);
  }
  // Channel credit near the bottom edge of every frame, so reposts still say where they came from.
  const mark = (o.watermark ?? '').trim();
  if (mark && total) {
    const Hh = p.settings.height, fs = Math.round(Math.min(W, Hh) * 0.03);
    const wm = text(start0, total, 0.5 - (fs * 1.1 + Hh * 0.014) / Hh, 0, { content: mark, fontFamily: 'Archivo Black', fontSize: fs, color: '#ffffff', strokeWidth: 0, align: 'center', singleLine: true, boxWidth: 0.8 });
    wm.name = 'Channel watermark';
    wm.transform = { ...wm.transform, opacity: 0.35 };
    put(T.watermark, wm);
  }

  // Stack the quiz tracks above the main track (front-most last in the list → top).
  for (const t of tracks) if (t.clips.length) q = createTrackAbove(q, t);
  // Sound effects on their own audio track.
  for (const [name, list] of [['Quiz sounds', audio], ['Quiz whooshes', swoosh], ['Intro voice', voice], ['Pokémon cries', cries]] as const) {
    if (!list.length) continue;
    const at = createTrack('audio', name);
    at.clips = list.slice().sort((a, b) => a.start - b.start);
    q = { ...q, tracks: [...q.tracks, at] };
  }
  // Background music: one bed under the whole video, dipping under every cry and voice-over.
  if (o.sounds.music && o.music !== 'none') {
    const windows = [...cries, ...voice].map((c) => [c.start, c.start + c.duration] as [number, number]);
    const clips = buildMusicClips(o.sounds.music, start0, total, Math.max(0, Math.min(1, o.musicVolume ?? MUSIC_DEFAULT_VOLUME)), windows);
    const mt = createTrack('audio', 'Background music');
    mt.clips = clips;
    q = { ...q, tracks: [...q.tracks, mt] };
  }
  const meta: QuizMeta = { kind: o.kind ?? 'guess', rounds: rounds.length, firstRound: o.firstRound, start: start0, roundStarts: plan.map((x) => roundsStart + x.at), roundLengths: plan.map((x) => x.len) };
  return { project: { ...q, quiz: meta }, start: start0, end: start0 + total };
}

/** Square crop (fractions of the picture) around `focus`, `zoom` times closer than the whole picture. */
export function zoomCrop(m: Pick<MediaItem, 'width' | 'height'>, focus: { x: number; y: number }, zoom: number): { left: number; top: number; right: number; bottom: number } {
  const mw = m.width ?? 1, mh = m.height ?? 1;
  const side = Math.min(mw, mh) / Math.max(1, zoom);
  const fw = side / mw, fh = side / mh;
  const left = Math.min(1 - fw, Math.max(0, focus.x - fw / 2));
  const top = Math.min(1 - fh, Math.max(0, focus.y - fh / 2));
  return { left, top, right: 1 - left - fw, bottom: 1 - top - fh };
}

const ZOOM_OUT = 0.6; // seconds for the reveal zoom-out
const ZOOMOUT_START = 4.5; // the zoom-out quiz starts this far in

/**
 * "Zoom" hide: the question shows a close-up of one part of the picture in a
 * circle; at the reveal it zooms out to the whole picture with a quick blur.
 */
function zoomReveal(pic: Clip, p: Project, r: QuizRound, zoom: number, revealAt: number): void {
  const { width: W, height: H } = p.settings;
  const crop = zoomCrop(r.picture, r.focus ?? { x: 0.5, y: 0.5 }, zoom);
  const full = pic.transform.scale;
  const close = (W * 0.56) / Math.min(W, H); // a square crop fits the frame's short side; fill the ring
  const a = revealAt, b = revealAt + ZOOM_OUT;
  const ramp = (from: number, to: number) => [{ t: 0, v: from, ease: 'hold' as const }, { t: a, v: from, ease: 'easeInOut' as const }, { t: b, v: to, ease: 'linear' as const }];
  pic.transform = { ...pic.transform, scale: close, crop };
  pic.keyframes = {
    ...pic.keyframes,
    scale: ramp(close, full),
    'crop.left': ramp(crop.left, 0), 'crop.top': ramp(crop.top, 0), 'crop.right': ramp(crop.right, 0), 'crop.bottom': ramp(crop.bottom, 0),
  };
  // Round window while zoomed in; it grows past the corners as it zooms out.
  const mask = { ...createMask('ellipse'), name: 'Zoom window', w: 1, h: 1, feather: 3 };
  mask.keyframes = { w: ramp(1, 2.2), h: ramp(1, 2.2) };
  pic.masks = [mask];
  // A quick blur as it zooms out, like a camera pulling back.
  const blur = createEffect('blur', { radius: 0 });
  pic.effects = [...pic.effects, blur];
  pic.keyframes[`fx.${blur.id}.radius`] = [{ t: 0, v: 0, ease: 'hold' }, { t: a, v: 0, ease: 'easeOut' }, { t: a + ZOOM_OUT * 0.45, v: 16, ease: 'easeIn' }, { t: b, v: 0, ease: 'linear' }];
}

function hideEffect(h: HideMode): { fx: ReturnType<typeof createEffect>; param: string; from: number; to: number } | null {
  switch (h) {
    case 'silhouette': return { fx: createEffect('silhouette', { amount: 100, r: 16, g: 18, b: 40 }), param: 'amount', from: 100, to: 0 };
    case 'blur': return { fx: createEffect('blur', { radius: 40 }), param: 'radius', from: 40, to: 0 };
    case 'pixelate': return { fx: createEffect('pixelate', { size: 60 }), param: 'size', from: 60, to: 2 };
    default: return null;
  }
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


/* ---------------- 16:9 thumbnail ---------------- */

/** YouTube-style thumbnail size. */
export const THUMB_W = 1920;
export const THUMB_H = 1080;

/** The green pill under the round count: what kind of quiz this is. */
export const THUMB_LABELS: Record<QuizKind, string> = {
  guess: "WHO'S THAT?", shiny: 'REAL VS FAKE', fake: 'REAL VS FAKE', odd: 'ODD ONE OUT', detail: 'DETAIL DETECTIVE',
  cry: 'GUESS THE CRY', zoomout: 'ZOOM OUT QUIZ', hilo: 'HIGHER OR LOWER', dex: 'POKÉDEX QUIZ', fusion: 'GUESS THE FUSION',
};

/** "30 ROUNDS" (or "1 ROUND"). */
export function thumbRoundsText(rounds: number): string {
  const n = Math.max(1, Math.floor(rounds));
  return `${n} ROUND${n === 1 ? '' : 'S'}`;
}

/**
 * A 1920 × 1080 thumbnail as an ordinary one-second project: the quiz's own
 * background, a neutral A/B/C/D grid on the right (no answer shown, nothing
 * dimmed or glowing) and big outlined text on the left — the round count in the
 * accent colour, and a bright green pill with the quiz type.
 * `base` is any project; its size is set to 1920 × 1080 here.
 */
export function buildThumbnail(
  base: Project,
  pictures: MediaItem[],
  o: Pick<QuizOptions, 'background' | 'bgColour' | 'accent' | 'kind'>,
  rounds: number,
): Project {
  const W = THUMB_W, H = THUMB_H, navy = '#1b2a57', dur = 1;
  let q: Project = { ...base, settings: { ...base.settings, width: W, height: H }, tracks: [], media: pictures };
  const bgStyle: ShapeStyle = { ...defaultShape(o.background, q.settings), fill: o.bgColour };
  if (o.background === 'speedlines') bgStyle.fill2 = lighten(o.bgColour, 0.25);
  if (o.background === 'streaks') { bgStyle.fill2 = lighten(o.bgColour, 0.3); bgStyle.color2 = darken(o.bgColour, 0.25); }
  q = addUnderlayClip(q, createShapeClip(bgStyle, 0, dur));

  const tracks: Track[] = [];
  const put = (c: Clip) => { const t = createTrack('visual', c.name); t.clips.push(c); tracks.push(t); };

  // Right: the 2 × 2 grid, centred in the right-hand half.
  const tile = 400, gap = 36, gx = 1432, gy = H / 2;
  const cardStyle: ShapeStyle = { ...defaultShape('rect'), width: tile, height: tile, radius: tile * 0.1, fill: '#ffffff', fill2: '#dfeaff', stroke: navy, strokeWidth: 9, shadow: 14 };
  for (let i = 0; i < 4; i++) {
    const cx = gx + ((i % 2) - 0.5) * (tile + gap), cy = gy + (Math.floor(i / 2) - 0.5) * (tile + gap);
    const x = (cx - W / 2) / W, y = (cy - H / 2) / H;
    const card = createShapeClip(cardStyle, 0, dur);
    card.name = `Card ${'ABCD'[i]}`;
    card.transform = { ...card.transform, x, y };
    put(card);
    const m = pictures[i];
    if (m) {
      const pic = createClipFromMedia(m, 0);
      pic.duration = dur;
      pic.fit = 'contain';
      pic.name = `Picture ${'ABCD'[i]}`;
      pic.transform = { ...pic.transform, x, y, scale: pictureScale(q, m, tile * 0.8) };
      put(pic);
    }
    const letter = text(0, dur, y - (tile * 0.36) / H, x - (tile * 0.36) / W, {
      content: 'ABCD'[i], fontFamily: 'Archivo Black', fontSize: Math.round(tile * 0.14), color: navy, background: o.accent, backgroundBorder: navy, backgroundBorderWidth: 6,
      backgroundPadding: Math.round(tile * 0.035), backgroundRadius: Math.round(tile * 0.05), backgroundFull: true, boxWidth: (tile * 0.12) / W, align: 'center',
    });
    letter.name = `Letter ${'ABCD'[i]}`;
    put(letter);
  }

  // Left: "[N] ROUNDS" over the quiz-type pill, both centred in the left-hand zone.
  const zoneX = 525, zoneW = 930, cx = (zoneX - W / 2) / W;
  const roundsText = thumbRoundsText(rounds);
  const big = Math.max(60, Math.min(190, Math.floor((zoneW * 0.93) / capsWidth(roundsText, 1))));
  const title = text(0, dur, -0.11, cx, {
    content: roundsText, fontFamily: 'Archivo Black', fontSize: big, color: o.accent, uppercase: true, strokeColor: navy, strokeWidth: Math.round(big * 0.16),
    singleLine: true, boxWidth: zoneW / W, align: 'center', lineHeight: 1, shadowColor: 'rgba(0,0,0,0.4)', shadowOffsetY: 10,
  });
  title.name = 'Rounds';
  put(title);
  const label = THUMB_LABELS[o.kind ?? 'guess'];
  const pillW = zoneW * 0.9;
  const small = Math.max(30, Math.min(104, Math.floor((pillW * 0.84) / capsWidth(label, 1))));
  const pill = text(0, dur, 0.2, cx, {
    content: label, fontFamily: 'Archivo Black', fontSize: small, color: '#ffffff', uppercase: true, strokeColor: navy, strokeWidth: Math.round(small * 0.14),
    background: SHINY_GREEN, backgroundBorder: navy, backgroundBorderWidth: 10, backgroundPadding: Math.round(small * 0.42), backgroundRadius: 999,
    backgroundBlock: true, singleLine: true, boxWidth: pillW / W, align: 'center', lineHeight: 1.05, shadowColor: 'rgba(0,0,0,0.4)', shadowOffsetY: 8,
  });
  pill.name = 'Quiz type';
  put(pill);

  for (const t of tracks) q = createTrackAbove(q, t);
  return q;
}
