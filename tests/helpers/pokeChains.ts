/**
 * PokéAPI's evolution chains, in the shape `/evolution-chain/{id}` answers
 * with, rebuilt from tests/fixtures/pokeapi-evolutions.json (which holds the
 * same facts in a compact form, taken from PokéAPI's own data).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ChainLink, EvoChain } from '../../src/core/pokeTrivia';

interface Node { s: number; d?: { t: string; i: string | null; l: number | null; x: boolean }; c?: Node[] }
interface Fixture { chains: { id: number; roots: Node[] }[] }

const fixture = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/pokeapi-evolutions.json'), 'utf8')) as Fixture;
export const CHAIN_IDS = fixture.chains.map((c) => c.id);

function detail(d: NonNullable<Node['d']>) {
  return {
    trigger: { name: d.t, url: `https://pokeapi.co/api/v2/evolution-trigger/${d.t}/` },
    item: d.i ? { name: d.i, url: `https://pokeapi.co/api/v2/item/${d.i}/` } : null,
    min_level: d.l,
    gender: null, held_item: null, known_move: null, known_move_type: null, location: null,
    min_happiness: d.x ? 220 : null, min_beauty: null, min_affection: null,
    needs_overworld_rain: false, party_species: null, party_type: null, relative_physical_stats: null,
    time_of_day: '', trade_species: null, turn_upside_down: false,
  };
}

function link(n: Node): ChainLink {
  return {
    species: { url: `https://pokeapi.co/api/v2/pokemon-species/${n.s}/` },
    evolution_details: n.d ? [detail(n.d) as never] : [],
    evolves_to: (n.c ?? []).map(link),
  };
}

/** The chain for an id, as PokéAPI would answer (only the first root, as the app reads one per id). */
export function chainFor(id: number): EvoChain | null {
  const c = fixture.chains.find((x) => x.id === id);
  return c ? { chain: link(c.roots[0]) } : null;
}
