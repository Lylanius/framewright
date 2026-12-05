/**
 * Rounds for the four-picture quizzes. Each shows four pictures shuffled into
 * A–D; one is the answer.
 *
 * - Spot the real shiny: the normal picture and the real shiny; two decoy colourings are made for you.
 * - Odd one out: the odd one out and three that match.
 * - Spot the fake shiny: three real shinies and one fake — a fan-style recolour made for you.
 * - Detail detective: the real picture; three copies, each with one small mistake, are made for you.
 *
 * Pictures can be filled in by Pokédex number (downloaded once and kept as
 * ordinary local pictures), and whole videos' worth of rounds can be filled
 * from a generation, skipping Pokémon you've already used. Odd one out's
 * filled rounds are real trivia questions (types, generation, legendary)
 * worked out from PokéAPI's data.
 */
import { useRef, useState } from 'react';
import { FUSION_RETRIES, fusionKey, parseDex, parseFusionId, pickDex, pickFusionPairs } from '../core/pokedex';
import { planOddRounds } from '../core/pokeTrivia';
import { formatStat, HILO_QUESTIONS, HILO_STATS, higherOf, pickStat, type HiloStat, type HiloValues } from '../core/pokeExtras';
import type { MarkBox } from '../core/quiz';
import { Icon } from './components/Icon';
import { makeDetailFiles } from './detailFakes';
import { GenFill, type FillChoice } from './GenFill';
import { dexEntry, evolutionTable, fetchCry, pokeInfo, species, typeTable } from './pokeapi';
import { FusionError, fetchFusion, type FusionSource } from './fusionFetch';
import { fetchArtwork } from './pokedexFetch';
import { suggestFocus } from './quizFocus';
import { makeFakes } from './shinyFakes';

export { rememberUsed, usedDex } from './GenFill';

/** Every quiz type except Who's that? keeps its rounds here (four cards, two cards, or one big card). */
export type GridKind = 'shiny' | 'odd' | 'fake' | 'detail' | 'cry' | 'dex' | 'zoomout' | 'hilo' | 'fusion';

interface KindSpec {
  /** Picture slots, always in this order. */
  sources: readonly string[];
  /** Pokédex number boxes (one = a single Pokémon for the round). */
  dex: readonly string[];
  /** Which slot is the right answer. */
  winner: number;
  /** Slots the app makes for you. */
  auto: readonly number[];
  answer: string;
  reroll: string | null;
  note: string;
  /** Can rounds be filled from a generation? */
  genFill: boolean;
  help: string;
}

export const KINDS: Record<GridKind, KindSpec> = {
  shiny: {
    sources: ['Normal', 'Real shiny', 'Decoy 1', 'Decoy 2'], dex: ['Pokédex #'], winner: 1, auto: [2, 3], answer: 'Real shiny', reroll: '🎲 New colours',
    note: 'Reveal note (optional)', genFill: true,
    help: 'Add the normal one and the real shiny (or type a Pokédex number and tap Fetch) — two decoys in random colours are made for you (🎲 for different colours, or tap a decoy to use your own picture).',
  },
  odd: {
    sources: ['Odd one out', 'Match 1', 'Match 2', 'Match 3'], dex: ['Odd', 'Match 1', 'Match 2', 'Match 3'], winner: 0, auto: [], answer: 'Odd one out', reroll: null,
    note: 'Reveal note (optional), e.g. ONLY DRAGON-TYPE', genFill: true,
    help: 'Add the odd one out and three that match (or type Pokédex numbers and tap Fetch). The reveal note shows on the winning card, always on one line.',
  },
  fake: {
    sources: ['Fake', 'Shiny 1', 'Shiny 2', 'Shiny 3'], dex: ['Fake', 'Shiny 1', 'Shiny 2', 'Shiny 3'], winner: 0, auto: [0], answer: 'Fake', reroll: '🎲 New fake',
    note: 'Reveal note (optional), e.g. FAKE RECOLOR', genFill: true,
    help: 'Type four Pokédex numbers and tap Fetch: three come in their real shiny colours, and the “Fake” one gets a made-up recolour that isn’t its real shiny. (Or add your own pictures — a picture in the Fake slot is used as it is.)',
  },
  cry: {
    sources: ['Answer', 'Other 1', 'Other 2', 'Other 3'], dex: ['Answer', 'Other 1', 'Other 2', 'Other 3'], winner: 0, auto: [], answer: 'The cry is', reroll: null,
    note: 'Name shown at the reveal', genFill: true,
    help: 'Type four Pokédex numbers and tap Fetch: the pictures, the first one’s cry (it plays at the start of the round and again halfway through the countdown) and its name come down for you. The first is the answer; the letters are shuffled.',
  },
  dex: {
    sources: ['Answer', 'Other 1', 'Other 2', 'Other 3'], dex: ['Answer', 'Other 1', 'Other 2', 'Other 3'], winner: 0, auto: [], answer: 'The entry is', reroll: null,
    note: 'Name shown at the reveal', genFill: true,
    help: 'Type four Pokédex numbers and tap Fetch: the first one’s Pokédex entry goes in the quote box (its name replaced by _____) and its name is the reveal note. You can edit the entry.',
  },
  zoomout: {
    sources: ['Picture'], dex: ['Pokédex #'], winner: 0, auto: [], answer: 'Picture', reroll: null,
    note: 'Name shown at the reveal', genFill: true,
    help: 'Add a picture (or a Pokédex number and tap Fetch). It starts zoomed in on a solid part (or blocky, in Pixelate style) and clears as the countdown runs out; the name appears in a green pill.',
  },
  hilo: {
    sources: ['Pokémon 1', 'Pokémon 2'], dex: ['Pokémon 1', 'Pokémon 2'], winner: 0, auto: [], answer: 'Winner', reroll: null,
    note: '', genFill: true,
    help: 'Type two Pokédex numbers and tap Fetch: a stat (weight, height, speed or attack) where they aren’t tied is picked, and both values show on the cards at the reveal. Change the stat below if you like.',
  },
  fusion: {
    sources: ['Fusion', 'Head', 'Body'], dex: ['Head #', 'Body #'], winner: 0, auto: [], answer: 'Fusion', reroll: null,
    note: 'Names shown at the reveal, e.g. CHARIZARD + SNORLAX', genFill: true,
    help: 'Type the head’s and the body’s Pokédex numbers (1–251) and tap Fetch: the fused picture (the fan-made one if an artist has drawn it, otherwise the auto-generated one), both originals’ official pictures and their names come down for you. Or add your own pictures and names.',
  },
  detail: {
    sources: ['Real', 'Edit 1', 'Edit 2', 'Edit 3'], dex: ['Pokédex #'], winner: 0, auto: [1, 2, 3], answer: 'Real one', reroll: '🎲 New edits',
    note: 'Reveal note (optional), e.g. THE REAL ONE', genFill: true,
    help: 'Add the real picture (or type a Pokédex number and tap Fetch) — three copies with one small mistake each are made for you: a marking in the wrong colour or missing, a detail made bigger, or the whole picture mirrored. The mistakes are circled at the reveal.',
  },
};

/** Spot the shiny's slot names (kept for older callers). */
export const SHINY_SOURCES = KINDS.shiny.sources;
export const ODD_SOURCES = KINDS.odd.sources;

export interface ShinyDraft {
  id: number;
  files: (File | null)[]; // by source
  urls: (string | null)[];
  /** order[slot] = which source is shown in slot A, B, C, D. */
  order: number[];
  /** Slots you filled yourself (the app won't replace them). */
  own: boolean[];
  /** Pokédex numbers typed in (by box). */
  dex: string[];
  /** Shown with the winning card at the reveal. */
  note: string;
  /** Detail detective: where each source's mistake is. */
  marks: (MarkBox | null)[];
  /** Spot the fake: the fake's Pokémon (normal + real shiny), to make a recolour that isn't its real shiny. */
  base?: { normal: File; shiny: File } | null;
  /** Pokédex numbers this round's pictures came from (remembered once the video is made). */
  fetched: number[];
  busy?: boolean;
  /** Guess the cry: the winner's cry (a local copy of the sound). */
  audio: File | null;
  /** Pokédex quiz: the entry in the quote box. */
  quote: string;
  /** Higher or lower: the stat asked about, and each source's numbers. */
  stat: HiloStat;
  info: (HiloValues | null)[];
  /** Zoom-out: the solid spot the zoom starts on (0..1 of the picture). */
  focus?: { x: number; y: number };
  /** Guess the fusion: which source the fused picture came from. */
  via?: FusionSource;
  /** Guess the fusion: the picture only loaded through the image helper (the sprite site doesn't allow direct loading). */
  helper?: boolean;
}
let seq = 1;
export function shuffled(n = 4): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** A new empty round (`count` = pictures it needs: 4 cards, 2 for higher or lower, 1 for zoom-out). */
export const blankShiny = (dex: string[] = ['', '', '', ''], count = 4): ShinyDraft => ({
  id: seq++, files: [null, null, null, null], urls: [null, null, null, null], order: shuffled(count), own: [false, false, false, false],
  dex: [...dex, '', '', '', ''].slice(0, 4), note: '', marks: [null, null, null, null], base: null, fetched: [],
  audio: null, quote: '', stat: 'weight', info: [null, null],
});
export const blankFor = (kind: GridKind, dex?: string[]) => blankShiny(dex, KINDS[kind].sources.length);
export const blankOdd = () => blankShiny();
export const shinyReady = (r: ShinyDraft) => r.files.every(Boolean) && !r.busy;
export const oddReady = shinyReady;
/** Which of the two Pokémon wins a higher-or-lower round (the one with more of the stat; 0 until both are fetched). */
export const hiloWinner = (r: ShinyDraft): 0 | 1 => (r.info[0] && r.info[1] ? higherOf(r.info[0][r.stat], r.info[1][r.stat]) : 0);
/** The stat asked about, if both Pokémon are known and not tied. */
export const hiloReady = (r: ShinyDraft): boolean => !!(r.info[0] && r.info[1] && r.info[0][r.stat] !== r.info[1][r.stat]);
/** Is a round complete for this quiz type? */
export function draftReady(kind: GridKind, r: ShinyDraft): boolean {
  if (kind === 'fusion') return !r.busy && !!r.files[0]; // the two originals are optional
  if (r.busy || !KINDS[kind].sources.every((_, i) => r.files[i])) return false;
  if (kind === 'cry') return !!r.audio;
  if (kind === 'dex') return r.quote.trim().length > 0;
  if (kind === 'hilo') return hiloReady(r);
  return true;
}
/** Guess the fusion: the pictures in the order the video uses them — the fused picture, then (if both are there) the head and the body. */
export const fusionSources = (r: ShinyDraft): number[] => [0, ...(r.files[1] && r.files[2] ? [1, 2] : [])];
export const shinyCorrect = (r: ShinyDraft) => r.order.indexOf(1);
export const oddCorrect = (r: ShinyDraft) => r.order.indexOf(0);
export const gridCorrect = (kind: GridKind, r: ShinyDraft) => Math.max(0, r.order.indexOf(kind === 'hilo' ? hiloWinner(r) : KINDS[kind].winner));
/** Detail detective marks in the order shown (A–D). */
export const gridMarks = (r: ShinyDraft) => r.order.map((src) => r.marks[src] ?? null);
const isEmpty = (r: ShinyDraft) => !r.files.some(Boolean) && !r.dex.some((d) => d.trim());

let cryPlayer: HTMLAudioElement | null = null;
/** Play a fetched cry through the speakers (just to hear it; the export uses its own copy of the sound). */
function playCry(f: Blob) {
  cryPlayer?.pause();
  const url = URL.createObjectURL(f);
  cryPlayer = new Audio(url);
  cryPlayer.onended = () => URL.revokeObjectURL(url);
  void cryPlayer.play().catch(() => URL.revokeObjectURL(url));
}

/* ---------------- the rounds ---------------- */

export function ShinyRounds({ kind = 'shiny', rounds, setRounds, firstRound, onActive, activeId, onError, onInfo = onError }: {
  kind?: GridKind;
  rounds: ShinyDraft[];
  setRounds: (fn: (rs: ShinyDraft[]) => ShinyDraft[]) => void;
  firstRound: number;
  onActive: (id: number) => void;
  activeId: number;
  onError: (msg: string) => void;
  onInfo?: (msg: string) => void;
}) {
  const spec = KINDS[kind];
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const [filling, setFilling] = useState(false);
  // The latest rounds (async steps below look things up after the screen has updated).
  const latest = useRef(rounds);
  latest.current = rounds;
  const current = (id: number) => latest.current.find((r) => r.id === id);
  const patch = (id: number, fn: (r: ShinyDraft) => ShinyDraft) => setRounds((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));
  /** Put pictures into slots (several can land together). `own` = you chose them. */
  const setFiles = (id: number, files: Record<number, File>, own: boolean, marks?: Record<number, MarkBox | null>) => patch(id, (x) => {
    const next = { ...x, files: x.files.slice(), urls: x.urls.slice(), own: x.own.slice(), marks: x.marks.slice() };
    for (const [k, f] of Object.entries(files)) {
      const src = Number(k);
      if (next.urls[src]) URL.revokeObjectURL(next.urls[src]!);
      next.files[src] = f;
      next.urls[src] = URL.createObjectURL(f);
      next.own[src] = own;
      next.marks[src] = marks?.[src] ?? null;
    }
    return next;
  });
  const setBusy = (id: number, busy: boolean) => patch(id, (x) => ({ ...x, busy }));
  /** Zoom-out: find a solid spot on the picture to start the zoom on. */
  const focusOn = (id: number, f: File) => new Promise<void>((resolve) => {
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { patch(id, (x) => ({ ...x, focus: suggestFocus(img, 4.5) })); URL.revokeObjectURL(url); resolve(); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(); };
    img.src = url;
  });

  /**
   * (Re)make the slots the app makes for you, keeping any you filled yourself.
   * `known` passes in pictures just set (the screen may not have caught up yet);
   * `free` slots count as made-for-you even if you'd filled them before.
   */
  const makeAuto = async (id: number, known: { files?: Record<number, File>; base?: { normal: File; shiny: File }; free?: number[] } = {}) => {
    const r = current(id);
    if (!r || !spec.auto.length) return;
    const file = (s: number) => known.files?.[s] ?? r.files[s];
    const mine = (s: number) => known.free?.includes(s) || !current(id)?.own[s];
    if (!spec.auto.some(mine)) return;
    const base = known.base ?? r.base;
    setBusy(id, true);
    try {
      const normal = file(0), real = file(1);
      if (kind === 'shiny' && normal && real) {
        const fakes = await makeFakes(normal, real);
        const put: Record<number, File> = {};
        fakes.forEach((fk, i) => { if (mine(2 + i)) put[2 + i] = fk; });
        setFiles(id, put, false);
      } else if (kind === 'fake' && base && mine(0)) {
        const [fk] = await makeFakes(base.normal, base.shiny);
        setFiles(id, { 0: new File([fk], fk.name.replace(/decoy \d/, 'fake'), { type: fk.type }) }, false);
      } else if (kind === 'detail' && normal) {
        const { files, marks } = await makeDetailFiles(normal);
        const put: Record<number, File> = {}, at: Record<number, MarkBox> = {};
        files.forEach((f, i) => { if (mine(1 + i)) { put[1 + i] = f; at[1 + i] = marks[i]; } });
        setFiles(id, put, false, at);
      }
    } catch (e) { onError((e as Error).message); } finally { setBusy(id, false); }
  };

  const pick = async (r: ShinyDraft, src: number, f: File) => {
    onActive(r.id);
    setFiles(r.id, { [src]: f }, true);
    // A new real picture means new made-for-you ones (but a picture you put in a made-for-you slot is kept).
    if ((kind === 'shiny' && src < 2) || (kind === 'detail' && src === 0)) await makeAuto(r.id, { files: { [src]: f } });
    if (kind === 'fake' && src === 0) patch(r.id, (x) => ({ ...x, base: null }));
    if (kind === 'zoomout') void focusOn(r.id, f);
    if (kind === 'fusion' && src === 0) patch(r.id, (x) => ({ ...x, via: undefined, helper: undefined }));
  };

  /** Guess the fusion: the fused picture, both originals' official pictures and both names, from the two numbers typed. */
  const fetchFusionRound = async (r: ShinyDraft, i: number) => {
    const [h, b] = r.dex;
    if (!h.trim() || !b.trim()) { onError(`Type both the Head # and the Body # for round ${i + 1}.`); return; }
    const head = parseFusionId(h), body = parseFusionId(b);
    if (head === null || body === null) { onError(`Fusions use Pokédex numbers from 1 to 251 — “${(head === null ? h : b).trim()}” isn’t one of those.`); return; }
    if (head === body) { onError(`Pick two different Pokémon for round ${i + 1} — a Pokémon can’t be fused with itself.`); return; }
    try { await loadFusionInto(r, head, body); } catch (e) { onError((e as Error).message); }
  };

  /** Fetch one pairing into a round: the fused picture, both originals and both names. Throws (and changes nothing) if any of it won't load. */
  const loadFusionInto = async (r: ShinyDraft, head: number, body: number) => {
    setBusy(r.id, true);
    try {
      const [fusion, headArt, bodyArt, headName, bodyName] = await Promise.all([fetchFusion(head, body), fetchArtwork(head), fetchArtwork(body), species(head), species(body)]);
      setFiles(r.id, { 0: fusion.file, 1: headArt, 2: bodyArt }, false);
      patch(r.id, (x) => ({ ...x, via: fusion.via, helper: fusion.helper, note: `${headName.name} + ${bodyName.name}`, fetched: [...new Set([...x.fetched, fusionKey(head, body)])] }));
    } finally { setBusy(r.id, false); }
  };

  /**
   * "Fill N rounds" for fusions: if a random pair's pictures won't load, quietly swap in a new random Gen 1–2 pair
   * (never one already tried or already in a round) — up to FUSION_RETRIES times per round — instead of showing an error.
   */
  const fetchFusionWithRetries = async (r: ShinyDraft, i: number, taken: Set<number>) => {
    let head = Number(r.dex[0]), body = Number(r.dex[1]), lastError = '', blockedInARow = 0;
    for (let retry = 0; ; retry++) {
      taken.add(fusionKey(head, body));
      try { await loadFusionInto(r, head, body); return; } catch (e) {
        lastError = (e as Error).message;
        // "Not found" is worth another pairing; "blocked / unreachable" three times running means another pairing won't help either.
        blockedInARow = e instanceof FusionError && e.blocked ? blockedInARow + 1 : 0;
      }
      if (retry >= FUSION_RETRIES || blockedInARow >= 3 || (typeof navigator !== 'undefined' && navigator.onLine === false)) break;
      const [next] = pickFusionPairs(1, taken);
      if (!next) break;
      head = next.head; body = next.body;
      patch(r.id, (x) => ({ ...x, dex: [String(head), String(body)] }));
    }
    onError(`Round ${i + 1}: couldn’t load a fusion picture, even after trying other pairs. ${lastError}`);
  };

  /** Fill pictures in from the Pokédex numbers typed for a round. */
  const fetchDex = async (r: ShinyDraft, i: number) => {
    onActive(r.id);
    if (kind === 'fusion') { await fetchFusionRound(r, i); return; }
    const one = spec.dex.length === 1;
    const wanted = r.dex.slice(0, spec.dex.length).map((v) => (v.trim() ? parseDex(v) : undefined));
    const bad = wanted.findIndex((n) => n === null);
    if (bad >= 0) { onError(`“${r.dex[bad].trim()}” isn’t a Pokédex number — use a number like 25.`); return; }
    if (!wanted.some((n) => n)) { onError(one ? `Type a Pokédex number for round ${i + 1} first.` : `Type at least one Pokédex number for round ${i + 1} first.`); return; }
    setBusy(r.id, true);
    try {
      const nums = wanted.filter((n): n is number => !!n);
      let known: Parameters<typeof makeAuto>[1] = {};
      if (kind === 'shiny') {
        const [normal, real] = await Promise.all([fetchArtwork(nums[0]), fetchArtwork(nums[0], true)]);
        setFiles(r.id, { 0: normal, 1: real }, false);
        known = { files: { 0: normal, 1: real } };
      } else if (kind === 'detail') {
        const real = await fetchArtwork(nums[0]);
        setFiles(r.id, { 0: real }, false);
        known = { files: { 0: real } };
      } else if (kind === 'odd') {
        const got = await Promise.all(wanted.map((n) => (n ? fetchArtwork(n) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        got.forEach((f, src) => { if (f) put[src] = f; });
        setFiles(r.id, put, true);
      } else if (kind === 'cry' || kind === 'dex') {
        // Four pictures; the first Pokémon is the answer — its cry (or Pokédex entry) and name come down too.
        const answer = wanted[0];
        if (!answer) { onError(`Type the answer’s Pokédex number (the first box) for round ${i + 1}.`); return; }
        const got = await Promise.all(wanted.map((n) => (n ? fetchArtwork(n) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        got.forEach((f, src) => { if (f) put[src] = f; });
        setFiles(r.id, put, true);
        if (kind === 'cry') {
          const [info, sp] = await Promise.all([pokeInfo(answer), species(answer)]);
          if (!info.cry) throw new Error(`PokéAPI has no cry for ${sp.name}.`);
          const audio = await fetchCry(info.cry, answer);
          patch(r.id, (x) => ({ ...x, audio, note: sp.name }));
        } else {
          const e = await dexEntry(answer);
          patch(r.id, (x) => ({ ...x, quote: e.entry, note: e.name }));
        }
      } else if (kind === 'zoomout') {
        const [file, sp] = await Promise.all([fetchArtwork(nums[0]), species(nums[0])]);
        setFiles(r.id, { 0: file }, false);
        patch(r.id, (x) => ({ ...x, note: sp.name }));
        void focusOn(r.id, file);
      } else if (kind === 'hilo') {
        if (wanted.length < 2 || !wanted[0] || !wanted[1]) { onError(`Type both Pokédex numbers for round ${i + 1}.`); return; }
        const [a, b] = wanted as number[];
        const [files, infos] = await Promise.all([Promise.all([fetchArtwork(a), fetchArtwork(b)]), Promise.all([pokeInfo(a), pokeInfo(b)])]);
        setFiles(r.id, { 0: files[0], 1: files[1] }, false);
        const vals: HiloValues[] = infos.map((x) => ({ weight: x.weight, height: x.height, speed: x.speed, attack: x.attack }));
        const stat = pickStat(vals[0], vals[1]);
        if (!stat) { onError(`Those two are tied on every stat — try another pair for round ${i + 1}.`); return; }
        patch(r.id, (x) => ({ ...x, info: vals, stat }));
      } else {
        // Spot the fake: real shinies for slots 1–3; the fake's Pokémon in both colours, to make a recolour from.
        const [fakeN, ...rest] = wanted;
        const shinies = await Promise.all(rest.map((n) => (n ? fetchArtwork(n, true) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        shinies.forEach((f, k) => { if (f) put[1 + k] = f; });
        setFiles(r.id, put, true);
        if (fakeN) {
          const [normal, shiny] = await Promise.all([fetchArtwork(fakeN), fetchArtwork(fakeN, true)]);
          patch(r.id, (x) => ({ ...x, base: { normal, shiny }, own: x.own.map((o, k) => (k === 0 ? false : o)) }));
          known = { base: { normal, shiny }, free: [0] };
        }
      }
      patch(r.id, (x) => ({ ...x, fetched: [...new Set([...x.fetched, ...nums])] }));
      setBusy(r.id, false);
      await makeAuto(r.id, known);
    } catch (e) { onError((e as Error).message); } finally { setBusy(r.id, false); }
  };

  /** Make rounds from Pokédex numbers (one list per round, with an optional reveal note) and fetch them all. */
  const fill = async (lists: { nums: number[]; note?: string }[], fetchOne: (r: ShinyDraft, i: number) => Promise<void> = fetchDex) => {
    if (!lists.length) return;
    const fresh = lists.map(({ nums, note }) => ({ ...blankFor(kind, nums.map(String)), note: note ?? '' }));
    // Replace the round(s) still empty; keep any you've started.
    setRounds((rs) => [...rs.filter((r) => !isEmpty(r)), ...fresh]);
    latest.current = [...latest.current.filter((r) => !isEmpty(r)), ...fresh];
    setFilling(true);
    try {
      for (const [k, r] of fresh.entries()) await fetchOne(r, latest.current.indexOf(r) >= 0 ? latest.current.indexOf(r) : k);
    } finally { setFilling(false); }
  };

  /** "Fill rounds from a generation": pick the Pokémon for each round, then fetch them. */
  const genFill = async (c: FillChoice) => {
    const where = c.gen ? `Gen ${c.gen}` : 'any generation';
    if (kind === 'odd') {
      // Real trivia: every Pokémon's types and how it evolves (PokéAPI — downloaded once, then kept on this device).
      setFilling(true);
      let lists: { nums: number[]; note: string }[] = [];
      try {
        const types = await typeTable();
        // Without the evolution data (offline, or PokéAPI busy) the type questions still work.
        const methods = await evolutionTable().catch(() => { onInfo('Evolution questions need PokéAPI’s evolution data — making type questions only for now.'); return new Map<number, string>(); });
        const plans = planOddRounds(c.count, { gen: c.gen, used: c.skip, types, methods });
        lists = plans.map((p) => ({ nums: [p.odd, ...p.matches], note: p.note }));
      } catch (e) { onError((e as Error).message); lists = []; } finally { setFilling(false); }
      if (!lists.length) { onError(`Couldn’t make an odd-one-out question from the Pokémon left in ${where}. Tap Reset or pick another generation.`); return; }
      if (lists.length < c.count) onInfo(`Only ${lists.length} fair question${lists.length === 1 ? '' : 's'} left in ${where} — tap Reset to reuse Pokémon, or pick another generation.`);
      await fill(lists);
      return;
    }
    if (kind === 'fusion') {
      // Random pairs from Gen 1 and 2 (#1–251), leaving out pairings already used in videos.
      const pairs = pickFusionPairs(c.count, c.skip);
      if (!pairs.length) { onError('No fusions left. Tap Reset to reuse them.'); return; }
      const taken = new Set([...c.skip, ...pairs.map((p) => fusionKey(p.head, p.body))]);
      await fill(pairs.map((p) => ({ nums: [p.head, p.body] })), (r, i) => { onActive(r.id); return fetchFusionWithRetries(r, i, taken); });
      return;
    }
    const per = kind === 'fake' || kind === 'cry' || kind === 'dex' ? 4 : kind === 'hilo' ? 2 : 1;
    const nums = pickDex(c.gen, c.count * per, c.skip, c.order);
    const lists: { nums: number[]; note?: string }[] = [];
    for (let i = 0; i + per <= nums.length; i += per) lists.push({ nums: nums.slice(i, i + per), note: kind === 'fake' ? 'FAKE RECOLOR' : undefined });
    if (!lists.length) { onError(`No Pokémon left in ${where}. Tap Reset or pick another generation.`); return; }
    if (lists.length < c.count) onInfo(`Only ${lists.length} round${lists.length === 1 ? '' : 's'}’ worth left in ${where}.`);
    await fill(lists);
  };

  const setDex = (r: ShinyDraft, box: number, v: string) => patch(r.id, (x) => ({ ...x, dex: x.dex.map((d, k) => (k === box ? v.replace(/[^\d#]/g, '').slice(0, 6) : d)) }));
  const one = spec.dex.length === 1;
  const dexInput = (r: ShinyDraft, i: number, box: number, label: string) => (
    <label key={box} className="dex-field">
      <span>{label}</span>
      <input className="input sm" inputMode="numeric" pattern="[0-9]*" placeholder="#" value={r.dex[box]} aria-label={`Round ${i + 1} ${one ? 'Pokédex number' : `${label} Pokédex number`}`}
        onChange={(e) => setDex(r, box, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void fetchDex(r, i); }} />
    </label>
  );

  return (
    <div className="quiz-rounds">
      {spec.genFill && <GenFill key={kind} kind={kind} busy={filling} onFill={(c) => void genFill(c)} />}
      {rounds.map((r, i) => (
        <div key={r.id} className={`quiz-round shiny-round${r.id === activeId && rounds.length > 1 ? ' previewing' : ''}`} onFocus={() => onActive(r.id)}>
          <div className="row wrap" style={{ rowGap: 4 }}><b style={{ whiteSpace: 'nowrap', flex: 'none' }}>Round {firstRound + i}</b>
            <span className="shiny-answer" style={{ whiteSpace: 'nowrap', flex: '1 0 auto' }}>{kind !== 'zoomout' && kind !== 'fusion' && (kind === 'hilo' ? hiloReady(r) : r.files[spec.winner]) && <>{spec.answer} is <b>{'ABCD'[gridCorrect(kind, r)]}</b></>}</span>
            <span className="row" style={{ gap: 2, marginLeft: 'auto' }}>
              {spec.reroll && spec.auto.some((s) => !r.own[s]) && (kind === 'fake' ? r.base : kind === 'shiny' ? r.files[0] && r.files[1] : r.files[0]) && (
                <button className="btn sm ghost" disabled={r.busy} onClick={() => { onActive(r.id); void makeAuto(r.id); }} aria-label={`${spec.reroll.replace('🎲 ', '')} for round ${i + 1}`}>{spec.reroll}</button>
              )}
              {kind !== 'zoomout' && kind !== 'fusion' && <button className="btn sm ghost" onClick={() => { onActive(r.id); patch(r.id, (x) => ({ ...x, order: shuffled(spec.sources.length) })); }} aria-label={`Shuffle round ${i + 1}`}>Shuffle</button>}
              {rounds.length > 1 && <button className="icon-btn sm" onClick={() => setRounds((rs) => rs.filter((x) => x.id !== r.id))} aria-label={`Remove round ${i + 1}`}><Icon name="trash" size={13} /></button>}
            </span>
          </div>
          <div className="dex-row" role="group" aria-label={`Auto-fill round ${i + 1} by Pokédex number`}>
            <span className="dex-title">Auto-fill by Pokédex #</span>
            <div className={`dex-inputs${one ? ' one' : ''}`}>
              {spec.dex.map((l, box) => dexInput(r, i, box, l))}
              <button className="btn sm" disabled={r.busy} onClick={() => void fetchDex(r, i)} aria-label={`Fetch round ${i + 1} from the Pokédex`}>
                <Icon name="download" size={13} />{r.busy ? 'Fetching…' : 'Fetch'}
              </button>
            </div>
          </div>
          <div className="shiny-slots">
            {spec.sources.map((name, src) => (
              <div key={src} className="shiny-slot">
                <button className={`quiz-pic${src === spec.winner ? ' real' : ''}`} onClick={() => inputs.current.get(`${r.id}-${src}`)?.click()} aria-label={`${name} picture for round ${i + 1}`}>
                  {r.urls[src] ? <img src={r.urls[src]!} alt="" style={kind === 'fusion' && src === 0 ? { imageRendering: 'pixelated' } : undefined} />
                    : spec.auto.includes(src) ? <small>{r.busy ? 'Making…' : 'Made for you'}</small>
                      : <><Icon name="image" size={20} /><small>{r.busy ? 'Loading…' : 'Add'}</small></>}
                  {r.urls[src] && kind !== 'zoomout' && kind !== 'fusion' && <span className="shiny-letter">{'ABCD'[r.order.indexOf(src)]}</span>}
                </button>
                <small className={src === spec.winner ? 'shiny-name real' : 'shiny-name'}>{name}</small>
                <input ref={(el) => { if (el) inputs.current.set(`${r.id}-${src}`, el); }} type="file" accept="image/*" hidden aria-label={`Round ${i + 1} ${name.toLowerCase()} file`}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(r, src, f); }} />
              </div>
            ))}
          </div>
          {kind === 'cry' && (
            <div className="row" style={{ gap: 6 }}>
              <button className="icon-btn sm" disabled={!r.audio} onClick={() => r.audio && playCry(r.audio)} aria-label={`Hear the cry for round ${i + 1}`}><Icon name="play" size={13} /></button>
              <small className="faint">{r.audio ? `Cry ready (${r.audio.name})` : 'No cry yet — type the numbers and tap Fetch.'}</small>
            </div>
          )}
          {kind === 'dex' && (
            <textarea className="input" rows={3} maxLength={160} value={r.quote} placeholder="Pokédex entry (use _____ where the name would be)" aria-label={`Round ${i + 1} Pokédex entry`}
              onChange={(e) => { const v = e.target.value; patch(r.id, (x) => ({ ...x, quote: v })); }} />
          )}
          {kind === 'hilo' && (
            <div className="row wrap" style={{ gap: 8 }}>
              <label className="row" style={{ gap: 6 }}><span className="faint">Stat</span>
                <select className="input sm" value={r.stat} onChange={(e) => { const v = e.target.value as HiloStat; patch(r.id, (x) => ({ ...x, stat: v })); }} aria-label={`Round ${i + 1} stat`}>
                  {HILO_STATS.map((st) => <option key={st} value={st}>{HILO_QUESTIONS[st]}</option>)}
                </select>
              </label>
              {r.info[0] && r.info[1] && <small className="faint">{formatStat(r.stat, r.info[0][r.stat])} vs {formatStat(r.stat, r.info[1][r.stat])}{r.info[0][r.stat] === r.info[1][r.stat] ? ' — tied! pick another stat' : ''}</small>}
            </div>
          )}
          {kind === 'fusion' && r.files[0] && <small className="faint" role="status">{r.via === 'custom' ? 'Fan-made fusion sprite.' : r.via === 'generated' ? 'Auto-generated fusion sprite (no fan-made one for this pair).' : r.via === 'gitlab' ? 'Fan-made fusion sprite (from the backup source).' : 'Your own picture.'}{r.helper ? ' Loaded through the image helper.' : ''}</small>}
          {kind !== 'hilo' && <input className="input" maxLength={kind === 'fusion' ? 40 : 32} value={r.note} placeholder={spec.note} aria-label={`Round ${i + 1} reveal note`}
            onChange={(e) => { const v = e.target.value; patch(r.id, (x) => ({ ...x, note: v })); }} />}
          <small className="faint">{spec.help}{kind === 'zoomout' || kind === 'hilo' || kind === 'fusion' ? '' : ' The letters are shuffled; tap Shuffle for a different order.'}</small>
        </div>
      ))}
      <button className="btn" onClick={() => setRounds((rs) => [...rs, blankFor(kind)])}><Icon name="plus" size={14} />Add a round</button>
    </div>
  );
}
