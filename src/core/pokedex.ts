/**
 * Pokédex artwork addresses (PokeAPI's public sprite collection on GitHub).
 * Only the number goes out; nothing of yours is sent anywhere.
 */
export const ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';

/** Official artwork for a Pokédex number, normal or shiny. */
export function artworkUrl(id: number, shiny = false): string {
  return `${ARTWORK_BASE}/${shiny ? 'shiny/' : ''}${id}.png`;
}

/**
 * A Pokédex number typed by hand: "25", "#025", " 6 " → 25, 25, 6.
 * Blank or not a whole number from 1 to 99999 → null.
 * (Alternate forms live at 10001 and up, so those work too.)
 */
export function parseDex(s: string): number | null {
  const t = s.trim().replace(/^#/, '');
  if (!/^\d{1,5}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 ? n : null;
}

/** File name for a fetched picture, e.g. "Pokédex #025 shiny.png". */
export function artworkName(id: number, shiny = false): string {
  return `Pokédex #${String(id).padStart(3, '0')}${shiny ? ' shiny' : ''}.png`;
}

/** National Pokédex numbers for each generation. */
export const GENERATIONS = [
  { gen: 1, region: 'Kanto', from: 1, to: 151 },
  { gen: 2, region: 'Johto', from: 152, to: 251 },
  { gen: 3, region: 'Hoenn', from: 252, to: 386 },
  { gen: 4, region: 'Sinnoh', from: 387, to: 493 },
  { gen: 5, region: 'Unova', from: 494, to: 649 },
  { gen: 6, region: 'Kalos', from: 650, to: 721 },
  { gen: 7, region: 'Alola', from: 722, to: 809 },
  { gen: 8, region: 'Galar & Hisui', from: 810, to: 905 },
  { gen: 9, region: 'Paldea', from: 906, to: 1025 },
] as const;

/** Every Pokédex number in a generation (0 = all generations). */
export function dexRange(gen: number): number[] {
  const gens = gen ? GENERATIONS.filter((g) => g.gen === gen) : GENERATIONS;
  return gens.flatMap((g) => Array.from({ length: g.to - g.from + 1 }, (_, i) => g.from + i));
}

/**
 * Pick `count` different Pokédex numbers from a generation, leaving out ones
 * already used. Random order, or in Pokédex order (the next unused ones).
 * Returns fewer if the generation runs out.
 */
export function pickDex(gen: number, count: number, used: Iterable<number> = [], order: 'random' | 'dex' = 'random', rand: () => number = Math.random): number[] {
  const skip = new Set(used);
  const left = dexRange(gen).filter((n) => !skip.has(n));
  if (order === 'dex') return left.slice(0, count);
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  return left.slice(0, count);
}

/* ---------------- Pokémon fusions ---------------- */

/** The fusion sprites cover Pokédex numbers 1–251 (Gen 1 and 2) here. */
export const FUSION_MAX = 251;
/**
 * Where fusion pictures come from, tried in this order until one loads (the head's number, then the body's):
 *   custom    – a fan-made sprite, where an artist has drawn that pairing;
 *   generated – the auto-generated sprite, which exists for every pairing;
 *   gitlab    – the Infinite Fusion fan-sprite repository, as a last resort.
 */
export const FUSION_SPRITE_SOURCES = [
  { via: 'custom', url: (head: number, body: number) => `https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/custom/${head}.${body}.png` },
  { via: 'generated', url: (head: number, body: number) => `https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/generated/${head}.${body}.png` },
  { via: 'gitlab', url: (head: number, body: number) => `https://gitlab.com/pokemoninfinitefusion/customsprites/-/raw/master/CustomBattlers/${head}.${body}.png` },
] as const;
/** The addresses to try for a pairing, in order. */
export const fusionUrls = (head: number, body: number): { via: (typeof FUSION_SPRITE_SOURCES)[number]['via']; url: string }[] =>
  FUSION_SPRITE_SOURCES.map((s) => ({ via: s.via, url: s.url(head, body) }));
/** When "Fill N rounds" can't load a random pair's pictures, how many other random pairs it tries per round before giving up. */
export const FUSION_RETRIES = 15;
/** File name for a fetched fusion picture, e.g. "Fusion 6.143.png". */
export const fusionName = (head: number, body: number): string => `Fusion ${head}.${body}.png`;
/** A whole number from 1 to 251, or null. */
export function parseFusionId(s: string): number | null {
  const n = parseDex(s);
  return n !== null && n <= FUSION_MAX ? n : null;
}
/** One number that stands for a pairing, for the "already used" list: head 6 + body 143 → 6143. */
export const fusionKey = (head: number, body: number): number => head * 1000 + body;

/**
 * Pick `count` different pairings (head ≠ body, both from 1–251), leaving out ones already used or already
 * chosen. `rand` makes it testable. Returns fewer if there aren't enough left (practically never).
 */
export function pickFusionPairs(count: number, used: Iterable<number> = [], rand: () => number = Math.random): { head: number; body: number }[] {
  const taken = new Set(used);
  const out: { head: number; body: number }[] = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 200 + 1000) {
    const head = 1 + Math.floor(rand() * FUSION_MAX);
    let body = 1 + Math.floor(rand() * (FUSION_MAX - 1));
    if (body >= head) body++; // never the same Pokémon twice
    const key = fusionKey(head, body);
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({ head, body });
  }
  return out;
}
