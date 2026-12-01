/**
 * Real Pokémon facts turned into quiz rounds.
 *
 * Odd one out: each round is a genuine trivia question — three Pokémon that
 * share something (a type, a generation, being ordinary) and one that doesn't.
 * Types come from PokéAPI's type lists (fetched on the device); generation
 * comes from the Pokédex number; legendary / mythical comes from PokéAPI's
 * species data (the lists below, checked again live for the round's odd one).
 *
 * Every candidate round is scored for fairness: if a *different* card also
 * stands out on an obvious fact (it's the only one from another generation,
 * the only pure type, the only one with some type…), viewers could argue for
 * it, so that round is passed over for a cleaner one.
 *
 * Pure functions (no network), so they're unit-tested.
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

export type OddRule = 'not-type' | 'pure-type' | 'only-type' | 'generation' | 'legendary' | 'mythical';
export interface OddPlan {
  odd: number;
  matches: number[];
  /** Short single-line reveal note, e.g. "NOT FLYING-TYPE". */
  note: string;
  rule: OddRule;
}

export const typeNote = (prefix: string, t: string) => `${prefix} ${t.toUpperCase()}-TYPE`;

type Rand = () => number;
const pick1 = <T>(a: readonly T[], rand: Rand): T => a[Math.floor(rand() * a.length)];
function sample<T>(a: readonly T[], n: number, rand: Rand): T[] {
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c.slice(0, n);
}

/**
 * How many *other* cards also stand out on an obvious fact. 0 = only the odd
 * one can be argued for. Facts checked: having each type, being a pure (single)
 * type, generation, and being legendary/mythical.
 */
export function ambiguity(odd: number, matches: number[], types: TypeTable): number {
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
  // Generation: three from one generation and one from another.
  const gens = cards.map(genOf);
  for (const g of new Set(gens)) flag(gens.map((x) => x === g));
  return others.size;
}

/** Does the odd one look like it belongs (shares a type with one of the three)? */
const blends = (odd: number, matches: number[], types: TypeTable) => {
  const t = types.get(odd) ?? [];
  return matches.some((m) => (types.get(m) ?? []).some((x) => t.includes(x)));
};

interface Ctx {
  /** Unused, not-yet-picked Pokémon in the chosen generation(s). */
  scope: number[];
  /** Unused, not-yet-picked Pokémon in every generation (for "from another generation"). */
  everywhere: number[];
  gen: number;
  types: TypeTable;
  rand: Rand;
}

type Draft = Omit<OddPlan, 'note'> & { note: string };
const has = (types: TypeTable, id: number, t: string) => (types.get(id) ?? []).includes(t);

/** One random attempt at a round for a rule (scored and filtered by the caller). */
function attempt(rule: OddRule, c: Ctx): Draft | null {
  const { types, rand } = c;
  const ordinary = c.scope.filter((id) => !isSpecial(id) && types.has(id));
  const typeCount = new Map<string, number>();
  for (const id of ordinary) for (const t of types.get(id)!) typeCount.set(t, (typeCount.get(t) ?? 0) + 1);
  switch (rule) {
    case 'not-type': {
      // Three share type T; the odd one doesn't — ideally it shares their other type (Water/Flying ×3 vs pure Water).
      const ts = [...typeCount].filter(([, n]) => n >= 3).map(([t]) => t);
      if (!ts.length) return null;
      const T = pick1(ts, rand);
      const withT = ordinary.filter((id) => has(types, id, T));
      const g0 = pick1(withT, rand);
      const U = types.get(g0)!.find((x) => x !== T);
      const same = U ? withT.filter((id) => id !== g0 && has(types, id, U)) : [];
      const group = same.length >= 2 && rand() < 0.8 ? [g0, ...sample(same, 2, rand)] : sample(withT, 3, rand);
      if (group.length < 3) return null;
      const lacks = ordinary.filter((id) => !has(types, id, T));
      const near = lacks.filter((id) => group.some((g) => types.get(g)!.some((x) => x !== T && has(types, id, x))));
      const pool = near.length && rand() < 0.85 ? near : lacks;
      if (!pool.length) return null;
      return { odd: pick1(pool, rand), matches: group, note: typeNote('NOT', T), rule };
    }
    case 'pure-type': {
      // Three dual types that include T; the odd one is pure T.
      const ts = [...typeCount.keys()].filter((t) => ordinary.some((id) => types.get(id)!.length === 1 && has(types, id, t)) &&
        ordinary.filter((id) => types.get(id)!.length === 2 && has(types, id, t)).length >= 3);
      if (!ts.length) return null;
      const T = pick1(ts, rand);
      const odd = pick1(ordinary.filter((id) => types.get(id)!.length === 1 && has(types, id, T)), rand);
      const group = sample(ordinary.filter((id) => types.get(id)!.length === 2 && has(types, id, T)), 3, rand);
      return { odd, matches: group, note: typeNote('PURE', T), rule };
    }
    case 'only-type': {
      // The odd one is the only one with T (rarer types count for more): Dragonite (Dragon/Flying) among three Flying types.
      const ts = [...typeCount].filter(([t, n]) => n >= 1 && ordinary.filter((id) => !has(types, id, t)).length >= 3);
      if (!ts.length) return null;
      const weights = ts.map(([, n]) => 1 / Math.sqrt(n));
      let r = rand() * weights.reduce((a, b) => a + b, 0), k = 0;
      for (; k < ts.length - 1; k++) { r -= weights[k]; if (r <= 0) break; }
      const T = ts[k][0];
      const odd = pick1(ordinary.filter((id) => has(types, id, T)), rand);
      const U = types.get(odd)!.find((x) => x !== T);
      const lacks = ordinary.filter((id) => !has(types, id, T));
      const shareU = U ? lacks.filter((id) => has(types, id, U)) : [];
      const group = shareU.length >= 3 && rand() < 0.85 ? sample(shareU, 3, rand) : sample(lacks, 3, rand);
      if (group.length < 3) return null;
      return { odd, matches: group, note: typeNote('ONLY', T), rule };
    }
    case 'generation': {
      // Three from one generation, one from another (one that shares a type with them, if possible).
      const byGen = new Map<number, number[]>();
      for (const id of ordinary) byGen.set(genOf(id), [...(byGen.get(genOf(id)) ?? []), id]);
      const gens = [...byGen].filter(([, ids]) => ids.length >= 3).map(([g]) => g);
      if (!gens.length) return null;
      const G = pick1(gens, rand);
      // One generation chosen: the odd one comes from outside it (that's the trick). All generations: any other one.
      const from = (c.gen ? c.everywhere : ordinary).filter((id) => !isSpecial(id) && types.has(id) && genOf(id) !== G);
      if (!from.length) return null;
      // Best: all four share a type (three Gen 1 Water types and a Gen 3 one), so only the generation gives it away.
      const inG = byGen.get(G)!;
      const shared = [...new Set(inG.flatMap((id) => types.get(id)!))].filter((t) => inG.filter((id) => has(types, id, t)).length >= 3 && from.some((id) => has(types, id, t)));
      if (shared.length && rand() < 0.85) {
        const T = pick1(shared, rand);
        const group = sample(inG.filter((id) => has(types, id, T)), 3, rand);
        const odd = pick1(from.filter((id) => has(types, id, T)), rand);
        return { odd, matches: group, note: `GEN ${genOf(odd)} POKÉMON`, rule };
      }
      const group = sample(inG, 3, rand);
      const near = from.filter((id) => blends(id, group, types));
      const odd = pick1(near.length && rand() < 0.85 ? near : from, rand);
      return { odd, matches: group, note: `GEN ${genOf(odd)} POKÉMON`, rule };
    }
    case 'legendary':
    case 'mythical': {
      // One legendary (or mythical) among three ordinary Pokémon — ones that share a type with it, from its generation.
      const list = rule === 'legendary' ? LEGENDARY : MYTHICAL;
      const specials = c.scope.filter((id) => list.has(id) && types.has(id));
      if (!specials.length) return null;
      const odd = pick1(specials, rand);
      const sameGen = ordinary.filter((id) => genOf(id) === genOf(odd));
      const base = sameGen.length >= 3 ? sameGen : ordinary;
      const share = base.filter((id) => (types.get(id) ?? []).some((t) => has(types, odd, t)));
      const group = share.length >= 3 && rand() < 0.85 ? sample(share, 3, rand) : sample(base, 3, rand);
      if (group.length < 3) return null;
      return { odd, matches: group, note: rule === 'legendary' ? 'LEGENDARY' : 'MYTHICAL', rule };
    }
  }
}

const RULE_WEIGHT: Record<OddRule, number> = { 'not-type': 3, 'only-type': 2, 'pure-type': 1.5, generation: 1.5, legendary: 1.5, mythical: 1 };

/** The best of many tries for one rule, or null if this rule can't make a fair round here. */
function bestFor(rule: OddRule, c: Ctx, maxAmbiguity: number, avoidNotes: Set<string>): OddPlan | null {
  let best: OddPlan | null = null, bestScore = Infinity;
  for (let k = 0; k < 80; k++) {
    const d = attempt(rule, c);
    if (!d || avoidNotes.has(d.note)) continue;
    const amb = ambiguity(d.odd, d.matches, c.types);
    if (amb > maxAmbiguity) continue;
    const score = amb * 10 + (blends(d.odd, d.matches, c.types) ? 0 : 3) + c.rand();
    if (score < bestScore) { best = d; bestScore = score; }
    if (amb === 0 && score < 1) break;
  }
  return best;
}

/**
 * Plan `count` odd-one-out rounds from a generation (0 = all), skipping
 * Pokédex numbers already used. Every round uses four different Pokémon and
 * no two rounds have the same note. Returns fewer if the generation runs out.
 */
export function planOddRounds(count: number, opts: { gen: number; used?: Iterable<number>; types: TypeTable; rand?: Rand }): OddPlan[] {
  const rand = opts.rand ?? Math.random;
  const taken = new Set(opts.used ?? []);
  const plans: OddPlan[] = [];
  const notes = new Set<string>();
  const rules = Object.keys(RULE_WEIGHT) as OddRule[];
  for (let i = 0; i < count; i++) {
    const c: Ctx = {
      scope: dexRange(opts.gen).filter((id) => !taken.has(id)),
      everywhere: dexRange(0).filter((id) => !taken.has(id)),
      gen: opts.gen, types: opts.types, rand,
    };
    // Rules in a weighted random order, so a video mixes question styles.
    const order: OddRule[] = [];
    const left = rules.slice();
    while (left.length) {
      const w = left.map((r) => RULE_WEIGHT[r]);
      let r = rand() * w.reduce((a, b) => a + b, 0), k = 0;
      for (; k < left.length - 1; k++) { r -= w[k]; if (r <= 0) break; }
      order.push(left.splice(k, 1)[0]);
    }
    let plan: OddPlan | null = null;
    // Cleanest first: no other card stands out at all; then allow one weak alternative.
    for (const maxAmb of [0, 1]) {
      for (const rule of order) { plan = bestFor(rule, c, maxAmb, notes); if (plan) break; }
      if (plan) break;
    }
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
