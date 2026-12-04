/**
 * Pure helpers for the Pokédex-entry quiz, Higher or Lower and the social caption.
 * (The downloading lives in ui/pokeapi.ts; everything here can be tested without a network.)
 */
import type { QuizKind } from './quiz';

/* ---------------- Pokédex entries ---------------- */

/** An entry as PokéAPI sends it, tidied: line breaks, form feeds and soft hyphens become plain spaces. */
export function cleanFlavor(raw: string): string {
  return raw
    .replace(/\u00ad/g, '') // soft hyphens vanish
    .replace(/[\n\f\r\u000b\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every mention of the Pokémon's own name becomes `_____` (any capitalisation, and with 's). */
export function hideName(text: string, name: string): string {
  const names = [...new Set([name, name.replace(/[.'’♀♂:]/g, '').trim()])].filter((n) => n.length > 1).sort((a, b) => b.length - a.length);
  if (!names.length) return text;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return text.replace(re, '_____');
}

export const MAX_ENTRY_CHARS = 130;

/** Shorten to whole sentences that fit; failing that, cut at a word and add “…”. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s|$)/g)?.map((x) => x.trim()) ?? [];
  let out = '';
  for (const sn of sentences) {
    if ((out ? `${out} ${sn}` : sn).length > max) break;
    out = out ? `${out} ${sn}` : sn;
  }
  if (out) return out;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).replace(/[,;:\s]+$/, '')}…`;
}

/**
 * Choose one short entry from the English flavour texts: cleaned, with the name hidden.
 * Entries that already fit (≤ 130 characters) are preferred and picked at random;
 * otherwise the shortest is trimmed to whole sentences. An entry that still shows the name
 * somewhere odd (e.g. in a different spelling) is skipped if another is available.
 */
export function pickEntry(entries: string[], name: string, rand: () => number = Math.random, max = MAX_ENTRY_CHARS): string | null {
  const clean = [...new Set(entries.map(cleanFlavor).filter((e) => e.length >= 12))];
  if (!clean.length) return null;
  const hidden = clean.map((e) => hideName(e, name)).filter((e) => !new RegExp(escapeRe(name), 'i').test(e));
  const pool = hidden.length ? hidden : clean.map((e) => hideName(e, name));
  const fits = pool.filter((e) => e.length <= max);
  if (fits.length) return fits[Math.floor(rand() * fits.length)];
  const short = pool.map((e) => shorten(e, max)).filter((e) => e.length >= 20);
  const best = (short.length ? short : pool).slice().sort((a, b) => a.length - b.length)[0];
  return best.length <= max ? best : shorten(best, max);
}

/* ---------------- Higher or lower ---------------- */

export type HiloStat = 'weight' | 'height' | 'speed' | 'attack';
export const HILO_STATS: readonly HiloStat[] = ['weight', 'height', 'speed', 'attack'];
/** What PokéAPI gives for a Pokémon that the stat questions need. Weight is in hectograms, height in decimetres. */
export type HiloValues = Record<HiloStat, number>;

export const HILO_QUESTIONS: Record<HiloStat, string> = { weight: 'WHO IS HEAVIER?', height: 'WHO IS TALLER?', speed: 'WHO IS FASTER?', attack: 'HIGHER ATTACK?' };

/** "45.0 kg", "1.2 m", or the plain number for speed and attack. */
export function formatStat(stat: HiloStat, value: number): string {
  if (stat === 'weight') return `${(value / 10).toFixed(1)} kg`;
  if (stat === 'height') return `${(value / 10).toFixed(1)} m`;
  return String(value);
}

/** Pick a stat where the two Pokémon aren't tied (random among the ones that differ), or null if all are tied. */
export function pickStat(a: HiloValues, b: HiloValues, rand: () => number = Math.random): HiloStat | null {
  const open = HILO_STATS.filter((s) => a[s] !== b[s]);
  return open.length ? open[Math.floor(rand() * open.length)] : null;
}

/** Which of the two has the higher value (0 or 1); ties go to the first. */
export const higherOf = (a: number, b: number): 0 | 1 => (b > a ? 1 : 0);

/* ---------------- social caption ---------------- */

const TAGS: Record<QuizKind, string[]> = {
  guess: ['#Pokemon', '#WhosThatPokemon', '#PokemonQuiz', '#Anime', '#Gaming'],
  shiny: ['#Pokemon', '#PokemonQuiz', '#ShinyPokemon', '#Anime', '#Gaming'],
  fake: ['#Pokemon', '#ShinyPokemon', '#PokemonQuiz', '#SpotTheFake', '#Gaming'],
  odd: ['#Pokemon', '#PokemonQuiz', '#OddOneOut', '#Anime', '#Gaming'],
  detail: ['#Pokemon', '#PokemonQuiz', '#SpotTheDifference', '#Anime', '#Gaming'],
  cry: ['#Pokemon', '#PokemonQuiz', '#PokemonCries', '#Anime', '#Gaming'],
  zoomout: ['#Pokemon', '#PokemonQuiz', '#GuessThePokemon', '#Anime', '#Gaming'],
  hilo: ['#Pokemon', '#PokemonQuiz', '#HigherOrLower', '#Anime', '#Gaming'],
  dex: ['#Pokemon', '#PokemonQuiz', '#Pokedex', '#Anime', '#Gaming'],
  fusion: ['#Pokemon', '#PokemonQuiz', '#PokemonFusion', '#GuessThePokemon', '#Gaming'],
};

const HOOKS: Record<QuizKind, string[]> = {
  guess: ['Can you name them all?', 'Only real fans get these right.', 'Think you know your Pokémon? Prove it.'],
  shiny: ['Can you spot the REAL shiny?', 'Real shiny or fake? Look closely…', 'Only true shiny hunters get these.'],
  fake: ['One of these shinies is FAKE. Can you find it?', 'Spot the fake shiny before the timer runs out!', 'Fan recolour or the real thing?'],
  odd: ['Find the odd one out before time runs out!', 'Three match. One doesn’t. Can you spot it?', 'Only one is different. Think fast!'],
  detail: ['Only one is drawn right. Can you spot it?', 'Spot the tiny mistakes!', 'Detail detective: which one is real?'],
  cry: ['Name the Pokémon from its CRY!', 'Close your eyes and listen… who is it?', 'Can you recognise these cries?'],
  zoomout: ['Can you guess it before it’s fully revealed?', 'Name the Pokémon as it comes into focus!', 'How early can you guess?'],
  hilo: ['Who’s bigger, faster, stronger? You decide!', 'Higher or lower? These Pokémon stats will surprise you.', 'Think you know your Pokémon stats?'],
  dex: ['Can you guess the Pokémon from its Pokédex entry?', 'Read the Pokédex entry… who is it?', 'Only real fans know these entries.'],
  fusion: ['Which TWO Pokémon were fused together?', 'Can you split the fusion back into its two Pokémon?', 'Two Pokémon, one weird mash-up. Name both!'],
};

/**
 * A ready-to-paste caption: a punchy hook (with the number of rounds), a call to action, and exactly five hashtags.
 * `seed` picks between the hooks, so the same quiz always gets the same caption.
 */
export function socialCaption(kind: QuizKind, rounds: number, seed = 0): string {
  const n = Math.max(1, Math.floor(rounds));
  const hooks = HOOKS[kind] ?? HOOKS.guess;
  const hook = hooks[Math.abs(seed + n) % hooks.length];
  const what = n === 1 ? '1 round' : `${n} rounds`;
  const cta = n <= 3 ? 'Drop your pick below 👇' : 'Drop your score below 👇';
  return `${hook} 🔥 ${what} of Pokémon — how many can you get?\n\n${cta}\n\n${(TAGS[kind] ?? TAGS.guess).join(' ')}`;
}
