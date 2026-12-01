/**
 * Pokémon facts from PokéAPI (https://pokeapi.co — free, no account).
 *
 * Only public Pokémon data comes down; nothing of yours goes up (requests are
 * sent without cookies or a referrer). Answers are kept on this device, so
 * each fact is downloaded once:
 *
 * - Types for every Pokémon come from PokéAPI's 18 type lists
 *   (`/type/{name}`, about 30 KB each) rather than `/pokemon/{id}` — that
 *   one is ~600 KB per Pokémon (it lists every move), far too heavy to look
 *   up a whole generation on a phone.
 * - Names and legendary / mythical come from `/pokemon-species/{id}`, fetched
 *   only for the Pokémon actually going into a video.
 */
import { prefs } from '../storage/db';
import type { TypeTable } from '../core/pokeTrivia';
import { DexError } from './pokedexFetch';

export const POKEAPI = 'https://pokeapi.co/api/v2';
export const TYPE_NAMES = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'] as const;
const MAX_DEX = 1025;
const TYPES_KEY = 'pokeTypes';
const SPECIES_KEY = 'pokeSpecies';
const KEEP_TYPES_MS = 90 * 24 * 3600 * 1000;

async function getJson<T>(path: string): Promise<T> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch(`${POKEAPI}/${path}`, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
  } catch {
    throw new DexError('Couldn’t reach PokéAPI (where the Pokémon facts come from). Check you’re online and try again.');
  } finally {
    window.clearTimeout(timer);
  }
  if (res.status === 404) throw new DexError(`PokéAPI has nothing for ${path.replace(/^pokemon-species\//, 'Pokédex #')}.`);
  if (!res.ok) throw new DexError(`PokéAPI didn’t answer (error ${res.status}). Try again in a moment.`);
  try { return (await res.json()) as T; } catch { throw new DexError('PokéAPI sent something that wasn’t readable. Try again in a moment.'); }
}

/** "https://pokeapi.co/api/v2/pokemon/6/" → 6 */
export const idFromUrl = (url: string): number => Number(/\/(\d+)\/?$/.exec(url)?.[1] ?? 0);

/* ---------------- types ---------------- */

interface TypeResponse { name: string; pokemon: { slot: number; pokemon: { name: string; url: string } }[] }

/** Build the table from PokéAPI's type lists (alternate forms, numbered 10001+, are left out). */
export function tableFromTypeLists(lists: TypeResponse[]): TypeTable {
  const slots = new Map<number, string[]>();
  for (const l of lists) for (const e of l.pokemon) {
    const id = idFromUrl(e.pokemon.url);
    if (!id || id > MAX_DEX) continue;
    const a = slots.get(id) ?? [];
    a[Math.max(0, e.slot - 1)] = l.name;
    slots.set(id, a);
  }
  return new Map([...slots].map(([id, a]) => [id, a.filter(Boolean)]));
}

let typesP: Promise<TypeTable> | null = null;

/** Every Pokémon's types (downloaded once, then kept on this device). */
export function typeTable(): Promise<TypeTable> {
  if (typesP) return typesP;
  const saved = prefs.get<{ v: number; at: number; t: Record<string, string> } | null>(TYPES_KEY, null);
  if (saved?.v === 1 && Date.now() - saved.at < KEEP_TYPES_MS && Object.keys(saved.t).length > 900) {
    typesP = Promise.resolve(new Map(Object.entries(saved.t).map(([id, t]) => [Number(id), t.split(' ')])));
    return typesP;
  }
  typesP = (async () => {
    const lists = await Promise.all(TYPE_NAMES.map((t) => getJson<TypeResponse>(`type/${t}`)));
    const table = tableFromTypeLists(lists);
    prefs.set(TYPES_KEY, { v: 1, at: Date.now(), t: Object.fromEntries([...table].map(([id, a]) => [id, a.join(' ')])) });
    return table;
  })();
  typesP.catch(() => { typesP = null; }); // a failed try can be retried
  return typesP;
}

/* ---------------- species: name, legendary, mythical ---------------- */

export interface SpeciesInfo { id: number; name: string; legendary: boolean; mythical: boolean; gen: number }
interface SpeciesResponse {
  id: number; name: string; is_legendary: boolean; is_mythical: boolean;
  generation: { name: string; url: string };
  names: { name: string; language: { name: string } }[];
}

/** A species answer → what the quiz needs. The English name keeps its proper spelling (Mr. Mime, Farfetch’d, Nidoran♀). */
export function speciesFrom(r: SpeciesResponse): SpeciesInfo {
  const en = r.names.find((n) => n.language.name === 'en')?.name;
  const fallback = r.name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return { id: r.id, name: en || fallback, legendary: !!r.is_legendary, mythical: !!r.is_mythical, gen: idFromUrl(r.generation.url) };
}

const speciesMem = new Map<number, Promise<SpeciesInfo>>();
type SavedSpecies = Record<string, [string, number, number]>; // id → [name, 1 legendary / 2 mythical, gen]

/** Name and legendary / mythical status for a Pokédex number (kept on this device once fetched). */
export function species(id: number): Promise<SpeciesInfo> {
  const hit = speciesMem.get(id);
  if (hit) return hit;
  const saved = prefs.get<SavedSpecies>(SPECIES_KEY, {})[id];
  const p = saved
    ? Promise.resolve({ id, name: saved[0], legendary: saved[1] === 1, mythical: saved[1] === 2, gen: saved[2] })
    : getJson<SpeciesResponse>(`pokemon-species/${id}`).then((r) => {
      const s = speciesFrom(r);
      const all = prefs.get<SavedSpecies>(SPECIES_KEY, {});
      all[id] = [s.name, s.legendary ? 1 : s.mythical ? 2 : 0, s.gen];
      prefs.set(SPECIES_KEY, all);
      return s;
    });
  speciesMem.set(id, p);
  p.catch(() => speciesMem.delete(id));
  return p;
}
