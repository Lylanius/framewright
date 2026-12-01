import { describe, expect, it } from 'vitest';
import fx from '../fixtures/pokeapi-fixture.json';
import { ambiguity, genOf, isSpecial, LEGENDARY, MYTHICAL, pickDistractors, planOddRounds, type TypeTable } from '../../src/core/pokeTrivia';
import { dexRange } from '../../src/core/pokedex';
import { idFromUrl, speciesFrom, tableFromTypeLists } from '../../src/ui/pokeapi';

// The fixture is PokéAPI's own data: types per Pokémon, English names, legendary and mythical lists.
const types: TypeTable = new Map(Object.entries(fx.types).map(([k, v]) => [Number(k), v as string[]]));
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** Is the round's note actually true? */
function holds(odd: number, m: number[], note: string): boolean {
  const t = (id: number) => types.get(id)!;
  let r: RegExpMatchArray | null;
  if ((r = note.match(/^NOT ([A-Z]+)-TYPE$/))) { const x = r[1].toLowerCase(); return !t(odd).includes(x) && m.every((id) => t(id).includes(x)); }
  if ((r = note.match(/^PURE ([A-Z]+)-TYPE$/))) { const x = r[1].toLowerCase(); return t(odd).length === 1 && t(odd)[0] === x && m.every((id) => t(id).length === 2 && t(id).includes(x)); }
  if ((r = note.match(/^ONLY ([A-Z]+)-TYPE$/))) { const x = r[1].toLowerCase(); return t(odd).includes(x) && m.every((id) => !t(id).includes(x)); }
  if ((r = note.match(/^GEN (\d) POKÉMON$/))) { const g = Number(r[1]); return genOf(odd) === g && m.every((id) => genOf(id) === genOf(m[0]) && genOf(id) !== g); }
  if (note === 'LEGENDARY') return LEGENDARY.has(odd) && m.every((id) => !isSpecial(id));
  if (note === 'MYTHICAL') return MYTHICAL.has(odd) && m.every((id) => !isSpecial(id));
  return false;
}

describe('odd one out trivia', () => {
  it('legendary / mythical lists match PokéAPI', () => {
    expect([...LEGENDARY].sort((a, b) => a - b)).toEqual(fx.legendary);
    expect([...MYTHICAL].sort((a, b) => a - b)).toEqual(fx.mythical);
  });
  it('every generation: true, fair questions, four different Pokémon each, no note twice, used ones skipped', () => {
    for (const gen of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const used = dexRange(gen).filter((_, i) => i % 5 === 0);
      const plans = planOddRounds(8, { gen, used, types, rand });
      expect(plans.length, `gen ${gen}`).toBe(8);
      const seen = new Set<number>();
      for (const p of plans) {
        const ids = [p.odd, ...p.matches];
        expect(new Set(ids).size).toBe(4);
        expect(holds(p.odd, p.matches, p.note), `gen ${gen}: ${p.note} ${ids}`).toBe(true);
        expect(ambiguity(p.odd, p.matches, types), `gen ${gen}: ${p.note} ${ids}`).toBeLessThanOrEqual(1);
        // The three that match come from the chosen generation (a "GEN n" odd one may come from outside it).
        if (gen) for (const id of p.matches) expect(genOf(id)).toBe(gen);
        for (const id of ids) { expect(used).not.toContain(id); expect(seen.has(id)).toBe(false); seen.add(id); }
        expect(p.note.length).toBeLessThanOrEqual(18);
      }
      expect(new Set(plans.map((p) => p.note)).size).toBe(plans.length);
    }
  });
  it('mostly unambiguous, and the rules are mixed', () => {
    const plans = planOddRounds(30, { gen: 0, types, rand });
    expect(plans.filter((p) => ambiguity(p.odd, p.matches, types) === 0).length).toBeGreaterThanOrEqual(27);
    expect(new Set(plans.map((p) => p.rule)).size).toBeGreaterThanOrEqual(4);
  });
  it('a known clean round scores 0; a round with a second standout does not', () => {
    // Pidgey, Spearow, Doduo (Normal/Flying) vs Rattata (pure Normal): only Rattata stands out.
    expect(ambiguity(19, [16, 21, 84], types)).toBe(0);
    // Swap in Zubat (Poison/Flying): now Zubat is the only one without Normal too.
    expect(ambiguity(19, [16, 21, 41], types)).toBeGreaterThan(0);
  });
  it('runs out gracefully', () => {
    const all = dexRange(6);
    expect(planOddRounds(5, { gen: 6, used: all, types, rand })).toEqual([]);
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
      expect(d.filter((id) => types.get(id)!.some((t) => types.get(ans)!.includes(t))).length).toBeGreaterThanOrEqual(2);
    }
    expect(pickDistractors(1, [1, 2, 3], null, 3, rand).sort()).toEqual([2, 3]);
  });
});

describe('PokéAPI answers', () => {
  it('type lists → each Pokémon’s types in slot order; alternate forms left out', () => {
    const t = tableFromTypeLists([
      { name: 'flying', pokemon: [{ slot: 2, pokemon: { name: 'charizard', url: 'https://pokeapi.co/api/v2/pokemon/6/' } }, { slot: 1, pokemon: { name: 'x', url: '/api/v2/pokemon/10100/' } }] },
      { name: 'fire', pokemon: [{ slot: 1, pokemon: { name: 'charizard', url: 'https://pokeapi.co/api/v2/pokemon/6/' } }, { slot: 1, pokemon: { name: 'charmander', url: 'https://pokeapi.co/api/v2/pokemon/4/' } }] },
    ]);
    expect(t.get(6)).toEqual(['fire', 'flying']);
    expect(t.get(4)).toEqual(['fire']);
    expect(t.has(10100)).toBe(false);
    expect(idFromUrl('https://pokeapi.co/api/v2/pokemon/25/')).toBe(25);
    expect(idFromUrl('/api/v2/generation/3')).toBe(3);
  });
  it('species → proper English name, legendary / mythical, generation', () => {
    const s = speciesFrom({ id: 122, name: 'mr-mime', is_legendary: false, is_mythical: false, generation: { name: 'generation-i', url: 'https://pokeapi.co/api/v2/generation/1/' }, names: [{ name: 'バリヤード', language: { name: 'ja' } }, { name: 'Mr. Mime', language: { name: 'en' } }] });
    expect(s).toEqual({ id: 122, name: 'Mr. Mime', legendary: false, mythical: false, gen: 1 });
    expect(speciesFrom({ id: 1, name: 'type-null', is_legendary: true, is_mythical: false, generation: { name: 'g', url: '/api/v2/generation/7/' }, names: [] }).name).toBe('Type Null');
  });
});
