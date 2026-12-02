/**
 * Real Pokémon facts turned into "Odd one out" quiz rounds.
 *
 * Every round has exactly ONE answer that can be argued for. Two rules make
 * the rounds:
 *
 * 1. Type lock — three Pokémon with the exact same typing (same primary AND
 *    secondary type, in order: Blastoise, Golduck, Vaporeon are all pure
 *    Water; Venusaur, Vileplume, Victreebel are Grass/Poison). The odd one has
 *    a different typing. The reveal note says the shared typing:
 *    "NOT PURE WATER" or "NOT GRASS/POISON".
 *
 * 2. Evolution method — three Pokémon that evolve the same way (Arcanine,
 *    Ninetales, Flareon: all Fire Stone) and one that evolves by level-up
 *    (Rapidash). The reveal note names the shared method: "NOT FIRE STONE EVO",
 *    "NOT TRADE EVO".
 *
 * Both rules are checked against every other fact a viewer might use: the
 * type of each Pokémon, whether it's single- or dual-typed, its generation,
 * whether it's legendary or mythical, and how it evolves. If any other card
 * would also stand out on one of those, the round is thrown out. And no round
 * is ever made where all four Pokémon have a different first type.
 *
 * Types come from PokéAPI's type lists, evolution methods from PokéAPI's
 * evolution chains (both fetched on the device). This file is pure logic,
 * so it's unit-tested.
 */
import { dexRange, GENERATIONS } from './pokedex';

/** Pokédex numbers PokéAPI marks `is_legendary` (species 1–1025). */
export const LEGENDARY = new Set([
  144, 145, 146, 150, 243, 244, 245, 249, 250, 377, 378, 379, 380, 381, 382, 383, 384, 480, 481, 482, 483, 484, 485, 486, 487, 488,
  638, 639, 640, 641, 642, 643, 644, 645, 646, 716, 717, 718, 772, 773, 785, 786, 787, 788, 789, 790, 791, 792, 800, 888, 889, 890,
  891, 892, 894, 895, 896, 897, 898, 905, 1001, 1002, 1003, 1004, 1007, 1008, 1014, 1015, 1016, 1017, 1024,
]);
/** Pokédex numbers PokéAPI marks `is_mythical`. */
export const MYTHICAL = new Set([151, 251, 385, 386, 489, 490, 491, 492, 493, 494, 647, 648, 649, 719, 720, 721, 801, 802, 807, 808, 809, 893, 1025]);

export const isSpecial = (id: number) => LEGENDARY.has(id) || MYTHICAL.has(id);
export const genOf = (id: number): number => GENERATIONS.find((g) => id >= g.from && id <= g.to)?.gen ?? 0;

/** Each Pokémon's types in slot order, e.g. 6 → ['fire', 'flying']. */
export type TypeTable = Map<number, string[]>;
/**
 * How each Pokémon evolves, by Pokédex number:
 * 'base' (doesn't evolve from anything), 'level' (level-up, nothing else),
 * 'item:<name>' (a stone or item, e.g. 'item:fire-stone'), 'trade' (plain trade),
 * or 'other' (happiness, a move, a place, a time of day…).
 */
export type MethodTable = Map<number, string>;

export type OddRule = 'type-lock' | 'evolution';
export interface OddPlan {
  odd: number;
  matches: number[];
  /** Short single-line reveal note, e.g. "NOT PURE WATER" or "NOT FIRE STONE EVO". */
  note: string;
  rule: OddRule;
}

/* ---------------- evolution methods (from PokéAPI's evolution chains) ---------------- */

/** One step in a chain, as PokéAPI describes it (only the fields we use). */
export interface EvoDetail {
  trigger?: { name: string } | null;
  item?: { name: string } | null;
  min_level?: number | null;
  /** Any other condition (gender, held item, time of day, a move, a place…). Empty values are null/false/''. */
  [key: string]: unknown;
}
export interface ChainLink {
  species: { url: string };
  evolution_details: EvoDetail[];
  evolves_to: ChainLink[];
}
export interface EvoChain { chain: ChainLink }

/** Fields that, when they have a value, make a step more than a plain level-up / stone / trade. */
const EXTRA_KEYS = [
  'gender', 'held_item', 'known_move', 'known_move_type', 'location', 'min_happiness', 'min_beauty', 'min_affection',
  'needs_overworld_rain', 'party_species', 'party_type', 'relative_physical_stats', 'time_of_day', 'trade_species', 'turn_upside_down',
];
const isSet = (v: unknown) => v !== null && v !== undefined && v !== '' && v !== false && v !== 0;

/** "https://pokeapi.co/api/v2/pokemon-species/6/" → 6 */
export const idFromUrl = (url: string): number => Number(/\/(\d+)\/?$/.exec(url)?.[1] ?? 0);

/** How one evolution step works, in the terms above. */
export function methodOf(d?: EvoDetail | null): string {
  if (!d) return 'other';
  if (EXTRA_KEYS.some((k) => isSet(d[k]))) return 'other';
  const t = d.trigger?.name;
  if (t === 'use-item' && d.item?.name) return `item:${d.item.name}`;
  if (t === 'trade') return 'trade';
  if (t === 'level-up' && isSet(d.min_level)) return 'level';
  return 'other';
}

/** Walk one evolution chain: roots are 'base', and each evolution gets its method. */
export function methodsFromChain(chain: EvoChain, out: MethodTable = new Map()): MethodTable {
  const walk = (link: ChainLink, root: boolean, detail?: EvoDetail) => {
    const id = idFromUrl(link.species.url);
    if (id && id <= 1025) out.set(id, root ? 'base' : methodOf(detail));
    for (const next of link.evolves_to ?? []) walk(next, false, next.evolution_details?.[0]);
  };
  walk(chain.chain, true);
  return out;
}

/* ---------------- helpers ---------------- */

type Rand = () => number;
const pick1 = <T>(a: readonly T[], rand: Rand): T => a[Math.floor(rand() * a.length)];
function sample<T>(a: readonly T[], n: number, rand: Rand): T[] {
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c.slice(0, n);
}
const up = (s: string) => s.toUpperCase();
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((t) => b.includes(t));

/** The method's label for a reveal note: "item:fire-stone" → "FIRE STONE", "trade" → "TRADE". */
export function methodLabel(m: string): string {
  return m === 'trade' ? 'TRADE' : up(m.slice(5).replace(/-/g, ' '));
}

/**
 * How many *other* cards also stand out on an obvious fact. 0 = the odd one
 * is the only card that can be argued for. Facts checked: each type, being
 * single- or dual-typed, generation, legendary / mythical, and (when the table
 * is given) how the Pokémon evolves.
 */
export function ambiguity(odd: number, matches: number[], types: TypeTable, methods?: MethodTable): number {
  const cards = [odd, ...matches];
  const ts = cards.map((id) => types.get(id) ?? []);
  const others = new Set<number>();
  const flag = (has: boolean[]) => {
    const n = has.filter(Boolean).length;
    const lone = n === 1 ? has.indexOf(true) : n === cards.length - 1 ? has.indexOf(false) : -1;
    if (lone > 0) others.add(cards[lone]); // index 0 is the odd one: that's the point
  };
  for (const t of new Set(ts.flat())) flag(ts.map((x) => x.includes(t)));
  flag(ts.map((x) => x.length === 1));
  flag(cards.map(isSpecial));
  for (const g of new Set(cards.map(genOf))) flag(cards.map((id) => genOf(id) === g));
  if (methods) for (const m of new Set(cards.map((id) => methods.get(id) ?? 'none'))) flag(cards.map((id) => (methods.get(id) ?? 'none') === m));
  return others.size;
}

/** Never all four different first types (the rule from the brief). */
const allFourDifferent = (cards: number[], types: TypeTable) => new Set(cards.map((id) => types.get(id)?.[0])).size === 4;

interface Ctx {
  /** Unused Pokémon in the chosen generation(s) (every generation when gen is 0). */
  scope: number[];
  gen: number;
  types: TypeTable;
  methods: MethodTable;
  rand: Rand;
}
interface Draft { odd: number; matches: number[]; note: string; rule: OddRule }

/** Rule 1: three with the exact same typing, and an odd one with a different typing. */
function typeLock(c: Ctx): Draft | null {
  const { types, rand } = c;
  const ids = c.scope.filter((id) => types.has(id));
  const byTyping = new Map<string, number[]>();
  for (const id of ids) { const k = types.get(id)!.join('/'); byTyping.set(k, [...(byTyping.get(k) ?? []), id]); }
  const groups = [...byTyping.values()].filter((g) => g.length >= 3);
  if (!groups.length) return null;
  const grp = pick1(groups, rand);
  const T = types.get(grp[0])!;
  // The odd one must differ in its types, not just in their order (so never "POISON/GRASS" against "GRASS/POISON").
  const others = ids.filter((id) => !grp.includes(id) && !sameSet(types.get(id)!, T));
  if (!others.length) return null;
  const near = others.filter((id) => types.get(id)!.some((t) => T.includes(t)));
  const odd = pick1(near.length && rand() < 0.85 ? near : others, rand);
  return {
    odd,
    matches: sample(grp, 3, rand),
    note: T.length === 1 ? `NOT PURE ${up(T[0])}` : `NOT ${T.map(up).join('/')}`,
    rule: 'type-lock',
  };
}

/** Rule 2: three that evolve the same way (a stone, an item or a trade), and one that evolves by level-up. */
function evolution(c: Ctx): Draft | null {
  const { methods, rand } = c;
  const ids = c.scope.filter((id) => methods.has(id));
  const byMethod = new Map<string, number[]>();
  for (const id of ids) {
    const m = methods.get(id)!;
    if (m.startsWith('item:') || m === 'trade') byMethod.set(m, [...(byMethod.get(m) ?? []), id]);
  }
  const groups = [...byMethod].filter(([, g]) => g.length >= 3);
  if (!groups.length) return null;
  const [m, grp] = pick1(groups, rand);
  const levellers = ids.filter((id) => methods.get(id) === 'level' && !grp.includes(id));
  if (!levellers.length) return null;
  const near = levellers.filter((id) => (c.types.get(id) ?? []).some((t) => grp.some((g) => (c.types.get(g) ?? []).includes(t))));
  const odd = pick1(near.length && rand() < 0.85 ? near : levellers, rand);
  return { odd, matches: sample(grp, 3, rand), note: `NOT ${methodLabel(m)} EVO`, rule: 'evolution' };
}

const RULES: Record<OddRule, (c: Ctx) => Draft | null> = { 'type-lock': typeLock, evolution };

/** Tries for one rule: the first round that passes every check. */
function bestFor(rule: OddRule, c: Ctx, avoidNotes: Set<string>): OddPlan | null {
  for (let k = 0; k < 120; k++) {
    const d = RULES[rule](c);
    if (!d || avoidNotes.has(d.note)) continue;
    const cards = [d.odd, ...d.matches];
    if (new Set(cards).size !== 4) continue;
    if (allFourDifferent(cards, c.types)) continue;
    if (ambiguity(d.odd, d.matches, c.types, c.methods) !== 0) continue;
    return { ...d };
  }
  return null;
}

/**
 * Plan `count` odd-one-out rounds from a generation (0 = all), skipping
 * Pokédex numbers already used. Every round uses four different Pokémon, has
 * exactly one answer, and no two rounds share a reveal note. Returns fewer if
 * the generation runs out of fair questions.
 */
export function planOddRounds(count: number, opts: { gen: number; used?: Iterable<number>; types: TypeTable; methods?: MethodTable; rand?: Rand }): OddPlan[] {
  const rand = opts.rand ?? Math.random;
  const taken = new Set(opts.used ?? []);
  const methods = opts.methods ?? new Map<number, string>();
  const plans: OddPlan[] = [];
  const notes = new Set<string>();
  const rules = Object.keys(RULES) as OddRule[];
  for (let i = 0; i < count; i++) {
    const c: Ctx = { scope: dexRange(opts.gen).filter((id) => !taken.has(id)), gen: opts.gen, types: opts.types, methods, rand };
    // Both rules, in a random order, so a video mixes the two kinds of question.
    const order = rules.slice().sort(() => rand() - 0.5);
    let plan: OddPlan | null = null;
    for (const rule of order) { plan = bestFor(rule, c, notes); if (plan) break; }
    if (!plan) break;
    plans.push(plan);
    notes.add(plan.note);
    for (const id of [plan.odd, ...plan.matches]) taken.add(id);
  }
  return plans;
}

/**
 * Wrong answers for "Who's that?": other Pokémon from the same pool, preferring
 * ones that share a type with the right answer (so the guess isn't too easy).
 */
export function pickDistractors(answer: number, pool: readonly number[], types: TypeTable | null, n = 3, rand: Rand = Math.random): number[] {
  const others = pool.filter((id) => id !== answer);
  const mine = types?.get(answer) ?? [];
  const close = types ? others.filter((id) => (types.get(id) ?? []).some((t) => mine.includes(t))) : [];
  const out = sample(close, Math.min(n, close.length, Math.max(1, n - 1)), rand);
  for (const id of sample(others, others.length, rand)) { if (out.length >= n) break; if (!out.includes(id)) out.push(id); }
  return out.slice(0, n);
}
