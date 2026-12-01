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
