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
 * - How each Pokémon evolves comes from PokéAPI's evolution chains
 *   (`/evolution-chain/{id}`, about 540 of them, a few KB each). They're
 *   downloaded once, in small batches, and kept on the device as one compact table.
 * - Names and legendary / mythical come from `/pokemon-species/{id}`, fetched
 *   only for the Pokémon actually going into a video.
 */
import { prefs } from '../storage/db';
import { idFromUrl, methodsFromChain, type EvoChain, type MethodTable, type TypeTable } from '../core/pokeTrivia';
import { DexError } from './pokedexFetch';
import { pickEntry } from '../core/pokeExtras';

export { idFromUrl };

export const POKEAPI = 'https://pokeapi.co/api/v2';
export const TYPE_NAMES = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'] as const;
const MAX_DEX = 1025;
const TYPES_KEY = 'pokeTypes';
const SPECIES_KEY = 'pokeSpecies';
const EVO_KEY = 'pokeEvo';
const MAX_CHAIN = 600; // evolution chains run to about 540; numbers past that answer "not found"
const KEEP_TYPES_MS = 90 * 24 * 3600 * 1000;

/** Fetch a PokéAPI address. A "not found" answer gives null when `allowMissing` is set, otherwise an error. */
async function fetchJson<T>(path: string, allowMissing: boolean): Promise<T | null> {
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
  if (res.status === 404 && allowMissing) return null;
  if (res.status === 404) throw new DexError(`PokéAPI has nothing for ${path.replace(/^pokemon-species\//, 'Pokédex #')}.`);
  if (!res.ok) throw new DexError(`PokéAPI didn’t answer (error ${res.status}). Try again in a moment.`);
  try { return (await res.json()) as T; } catch { throw new DexError('PokéAPI sent something that wasn’t readable. Try again in a moment.'); }
}

async function getJson<T>(path: string): Promise<T> {
  return (await fetchJson<T>(path, false)) as T;
}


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

/* ---------------- evolution methods ---------------- */

let evoP: Promise<MethodTable> | null = null;

/** How every Pokémon evolves (downloaded once, then kept on this device for 90 days). */
export function evolutionTable(): Promise<MethodTable> {
  if (evoP) return evoP;
  const saved = prefs.get<{ v: number; at: number; m: Record<string, string> } | null>(EVO_KEY, null);
  if (saved?.v === 1 && Date.now() - saved.at < KEEP_TYPES_MS && Object.keys(saved.m).length > 900) {
    evoP = Promise.resolve(new Map(Object.entries(saved.m).map(([id, m]) => [Number(id), m])));
    return evoP;
  }
  evoP = (async () => {
    const table: MethodTable = new Map();
    const ids = Array.from({ length: MAX_CHAIN }, (_, i) => i + 1);
    for (let i = 0; i < ids.length; i += 12) {
      // A dozen at a time: quick on a phone, and gentle on PokéAPI.
      const chains = await Promise.all(ids.slice(i, i + 12).map((id) => fetchJson<EvoChain>(`evolution-chain/${id}`, true)));
      for (const c of chains) if (c) methodsFromChain(c, table);
    }
    if (table.size < 900) throw new DexError('PokéAPI’s evolution data came back incomplete. Try again in a moment.');
    prefs.set(EVO_KEY, { v: 1, at: Date.now(), m: Object.fromEntries(table) });
    return table;
  })();
  evoP.catch(() => { evoP = null; }); // a failed try can be retried
  return evoP;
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

/* ---------------- stats and cries (/pokemon/{id}) ---------------- */

export interface PokeInfo { id: number; weight: number; height: number; speed: number; attack: number; cry: string | null }
interface PokemonResponse {
  id: number; weight: number; height: number;
  stats: { base_stat: number; stat: { name: string } }[];
  cries?: { latest?: string | null; legacy?: string | null };
}
const INFO_KEY = 'pokeInfo';
const infoMem = new Map<number, Promise<PokeInfo>>();
type SavedInfo = Record<string, [number, number, number, number, string]>; // id → [weight, height, speed, attack, cry]

/** Weight, height, speed, attack and the cry's address for one Pokémon (kept on this device once fetched). */
export function pokeInfo(id: number): Promise<PokeInfo> {
  const hit = infoMem.get(id);
  if (hit) return hit;
  const saved = prefs.get<SavedInfo>(INFO_KEY, {})[id];
  const p: Promise<PokeInfo> = saved
    ? Promise.resolve({ id, weight: saved[0], height: saved[1], speed: saved[2], attack: saved[3], cry: saved[4] || null })
    : getJson<PokemonResponse>(`pokemon/${id}`).then((r) => {
      const stat = (n: string) => r.stats.find((x) => x.stat.name === n)?.base_stat ?? 0;
      const info: PokeInfo = { id, weight: r.weight, height: r.height, speed: stat('speed'), attack: stat('attack'), cry: r.cries?.legacy || r.cries?.latest || null };
      const all = prefs.get<SavedInfo>(INFO_KEY, {});
      all[id] = [info.weight, info.height, info.speed, info.attack, info.cry ?? ''];
      prefs.set(INFO_KEY, all);
      return info;
    });
  infoMem.set(id, p);
  p.catch(() => infoMem.delete(id));
  return p;
}

/**
 * Download a cry as a local file. Going through a Blob (and never an <audio src> from another site)
 * is what keeps the export from failing: the sound is decoded from this device's copy.
 */
export async function fetchCry(url: string, id: number): Promise<File> {
  let res: Response;
  try { res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch { throw new DexError('Couldn’t download the cry. Check you’re online and try again.'); }
  if (!res.ok) throw new DexError(`The cry for Pokédex #${id} wasn’t available (error ${res.status}).`);
  const blob = await res.blob();
  const ext = /\.(ogg|mp3|wav|m4a)(\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? 'ogg';
  const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : ext === 'm4a' ? 'audio/mp4' : 'audio/ogg';
  return new File([blob], `cry-${id}.${ext}`, { type });
}

/** The Pokémon's English name and one short Pokédex entry with its name hidden (from /pokemon-species/{id}). */
export async function dexEntry(id: number): Promise<{ name: string; entry: string }> {
  const r = await getJson<SpeciesResponse & { flavor_text_entries: { flavor_text: string; language: { name: string } }[] }>(`pokemon-species/${id}`);
  const info = speciesFrom(r);
  const entry = pickEntry(r.flavor_text_entries.filter((f) => f.language.name === 'en').map((f) => f.flavor_text), info.name);
  if (!entry) throw new DexError(`PokéAPI has no English Pokédex entry for #${id}.`);
  return { name: info.name, entry };
}
