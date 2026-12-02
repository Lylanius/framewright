import { describe, expect, it } from 'vitest';
import fx from '../fixtures/pokeapi-fixture.json';
import { chainFor, CHAIN_IDS } from '../helpers/pokeChains';
import { ambiguity, genOf, isSpecial, LEGENDARY, MYTHICAL, methodLabel, methodOf, methodsFromChain, pickDistractors, planOddRounds, type MethodTable, type TypeTable } from '../../src/core/pokeTrivia';
import { dexRange } from '../../src/core/pokedex';
import { idFromUrl, speciesFrom, tableFromTypeLists } from '../../src/ui/pokeapi';

// The fixtures are PokéAPI's own data: types per Pokémon, English names, legendary and mythical lists,
// and every evolution chain (rebuilt in PokéAPI's shape by tests/helpers/pokeChains.ts).
const types: TypeTable = new Map(Object.entries(fx.types).map(([k, v]) => [Number(k), v as string[]]));
const methods: MethodTable = new Map();
for (const id of CHAIN_IDS) { const c = chainFor(id); if (c) methodsFromChain(c, methods); }
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const t = (id: number) => types.get(id)!;
const m = (id: number) => methods.get(id);

/** Is the round's note true of the four cards? */
function holds(odd: number, group: number[], note: string): boolean {
  let r: RegExpMatchArray | null;
  if ((r = note.match(/^NOT PURE ([A-Z]+)$/))) { const x = r[1].toLowerCase(); return group.every((id) => t(id).length === 1 && t(id)[0] === x) && !(t(odd).length === 1 && t(odd)[0] === x); }
  if ((r = note.match(/^NOT ([A-Z]+)\/([A-Z]+)$/))) {
    const want = [r[1].toLowerCase(), r[2].toLowerCase()];
    return group.every((id) => t(id).join('/') === want.join('/')) && t(odd).join('/') !== want.join('/') && !(t(odd).length === 2 && want.every((x) => t(odd).includes(x)));
  }
  if ((r = note.match(/^NOT ([A-Z ]+) EVO$/))) {
    const label = r[1];
    const method = label === 'TRADE' ? 'trade' : `item:${label.toLowerCase().replace(/ /g, '-')}`;
    return group.every((id) => m(id) === method) && m(odd) === 'level';
  }
  return false;
}

describe('how Pokémon evolve', () => {
  it('reads PokéAPI’s evolution details: stones, level-up, trade, and anything with extra conditions', () => {
    expect(methodOf({ trigger: { name: 'use-item' }, item: { name: 'fire-stone' }, min_level: null, held_item: null, time_of_day: '' })).toBe('item:fire-stone');
    expect(methodOf({ trigger: { name: 'level-up' }, min_level: 40, gender: null, time_of_day: '', min_happiness: null })).toBe('level');
    expect(methodOf({ trigger: { name: 'trade' }, item: null, min_level: null, trade_species: null })).toBe('trade');
    expect(methodOf({ trigger: { name: 'trade' }, held_item: { name: 'metal-coat' } })).toBe('other');
    expect(methodOf({ trigger: { name: 'level-up' }, min_level: 30, time_of_day: 'night' })).toBe('other');
    expect(methodOf({ trigger: { name: 'level-up' }, min_level: null })).toBe('other');
    expect(methodOf({ trigger: { name: 'high-friendship' }, min_happiness: 220 })).toBe('other');
    expect(methodLabel('item:fire-stone')).toBe('FIRE STONE');
    expect(methodLabel('trade')).toBe('TRADE');
  });
  it('the chains give every Pokémon a method, and the examples from the brief are right', () => {
    expect(methods.size).toBeGreaterThanOrEqual(1000);
    // Arcanine, Ninetales and Flareon are all Fire Stone evolutions; Rapidash evolves by level-up.
    expect(m(59)).toBe('item:fire-stone');
    expect(m(38)).toBe('item:fire-stone');
    expect(m(136)).toBe('item:fire-stone');
    expect(m(78)).toBe('level');
    expect([...methods].filter(([id, x]) => x === 'item:fire-stone' && id <= 151).map(([id]) => id).sort((a, b) => a - b)).toEqual([38, 59, 136]);
    expect(m(1)).toBe('base');
    expect(m(94)).toBe('trade'); // Gengar
  });
});

describe('odd one out rules', () => {
  it('the legendary / mythical lists match PokéAPI', () => {
    expect([...LEGENDARY].sort((a, b) => a - b)).toEqual(fx.legendary);
    expect([...MYTHICAL].sort((a, b) => a - b)).toEqual(fx.mythical);
  });
  it('every round has ONE answer: true note, exact match, nothing else stands out, never all-different types', () => {
    for (const gen of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const used = dexRange(gen).filter((_, i) => i % 5 === 0);
      const plans = planOddRounds(6, { gen, used, types, methods, rand });
      const notes = new Set<string>();
      const seen = new Set<number>();
      for (const p of plans) {
        const cards = [p.odd, ...p.matches];
        expect(new Set(cards).size, `gen ${gen}`).toBe(4);
        expect(new Set(cards.map((id) => t(id)[0])).size, `gen ${gen}: ${p.note}`).toBeLessThan(4);
        expect(holds(p.odd, p.matches, p.note), `gen ${gen}: ${p.note} ${cards}`).toBe(true);
        expect(ambiguity(p.odd, p.matches, types, methods), `gen ${gen}: ${p.note} ${cards}`).toBe(0);
        if (gen) for (const id of p.matches) expect(genOf(id)).toBe(gen);
        for (const id of cards) { expect(used).not.toContain(id); expect(seen.has(id)).toBe(false); seen.add(id); }
        expect(notes.has(p.note)).toBe(false);
        notes.add(p.note);
        expect(p.note.length).toBeLessThanOrEqual(22);
      }
    }
  });
  it('both kinds of question are made, and the Rapidash example is a clean round', () => {
    const plans = planOddRounds(40, { gen: 0, types, methods, rand });
    expect(new Set(plans.map((p) => p.rule))).toEqual(new Set(['type-lock', 'evolution']));
    // Arcanine, Ninetales, Flareon (Fire Stone) against Rapidash (level-up): only Rapidash can be argued for.
    expect(ambiguity(78, [59, 38, 136], types, methods)).toBe(0);
    expect(holds(78, [59, 38, 136], 'NOT FIRE STONE EVO')).toBe(true);
  });
  it('a round is thrown out if a second Pokémon could be argued for (Blastoise brief example)', () => {
    // Blastoise, Golduck, Vaporeon are pure Water and Omanyte is Rock/Water — but Vaporeon is also the only
    // Stone evolution among them, so Vaporeon could be argued for too. Not one undeniable answer.
    expect(t(134)).toEqual(['water']);
    expect(ambiguity(138, [9, 55, 134], types, methods)).toBeGreaterThan(0);
    // Without the evolution facts it would look fine, which is why both rules are checked.
    expect(ambiguity(138, [9, 55, 134], types)).toBe(0);
  });
  it('runs out gracefully', () => {
    expect(planOddRounds(5, { gen: 6, used: dexRange(6), types, methods, rand })).toEqual([]);
  });
  it('every generation gives at least one round, and Gen 1 fills a whole video', () => {
    for (const gen of [1, 2, 3, 4, 5, 6, 7, 8, 9]) expect(planOddRounds(1, { gen, types, methods, rand }).length, `gen ${gen}`).toBe(1);
    expect(planOddRounds(6, { gen: 1, types, methods, rand }).length).toBe(6);
  });
});

describe('who’s that distractors', () => {
  it('three others from the pool, sharing a type with the answer where possible', () => {
    const pool = dexRange(1);
    for (const ans of [7, 25, 94, 143]) {
      const d = pickDistractors(ans, pool, types, 3, rand);
      expect(d).toHaveLength(3);
      expect(new Set(d).size).toBe(3);
      expect(d).not.toContain(ans);
      for (const id of d) expect(pool).toContain(id);
      expect(d.filter((id) => t(id).some((x) => t(ans).includes(x))).length).toBeGreaterThanOrEqual(2);
    }
    expect(pickDistractors(1, [1, 2, 3], null, 3, rand).sort()).toEqual([2, 3]);
  });
});

describe('PokéAPI answers', () => {
  it('type lists → each Pokémon’s types in slot order; alternate forms left out', () => {
    const tt = tableFromTypeLists([
      { name: 'flying', pokemon: [{ slot: 2, pokemon: { name: 'charizard', url: 'https://pokeapi.co/api/v2/pokemon/6/' } }, { slot: 1, pokemon: { name: 'x', url: '/api/v2/pokemon/10100/' } }] },
      { name: 'fire', pokemon: [{ slot: 1, pokemon: { name: 'charizard', url: 'https://pokeapi.co/api/v2/pokemon/6/' } }, { slot: 1, pokemon: { name: 'charmander', url: 'https://pokeapi.co/api/v2/pokemon/4/' } }] },
    ]);
    expect(tt.get(6)).toEqual(['fire', 'flying']);
    expect(tt.get(4)).toEqual(['fire']);
    expect(tt.has(10100)).toBe(false);
    expect(idFromUrl('https://pokeapi.co/api/v2/pokemon/25/')).toBe(25);
    expect(idFromUrl('/api/v2/generation/3')).toBe(3);
  });
  it('species → proper English name, legendary / mythical, generation', () => {
    const s = speciesFrom({ id: 122, name: 'mr-mime', is_legendary: false, is_mythical: false, generation: { name: 'generation-i', url: 'https://pokeapi.co/api/v2/generation/1/' }, names: [{ name: 'バリヤード', language: { name: 'ja' } }, { name: 'Mr. Mime', language: { name: 'en' } }] });
    expect(s).toEqual({ id: 122, name: 'Mr. Mime', legendary: false, mythical: false, gen: 1 });
    expect(speciesFrom({ id: 1, name: 'type-null', is_legendary: true, is_mythical: false, generation: { name: 'g', url: '/api/v2/generation/7/' }, names: [] }).name).toBe('Type Null');
  });
  it('isSpecial covers both lists', () => {
    expect(isSpecial(144)).toBe(true);
    expect(isSpecial(151)).toBe(true);
    expect(isSpecial(25)).toBe(false);
  });
});
