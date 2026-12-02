/**
 * "Fill rounds from a generation" — the same panel for every quiz style.
 * It only collects the choices; each quiz style decides what a round needs
 * (one Pokémon, four, or a trivia question) and fetches the pictures.
 *
 * Also keeps the list of Pokémon already used in videos, per quiz style, so
 * "Skip ones I've already used" carries on from the last video.
 */
import { useState } from 'react';
import { dexRange, GENERATIONS } from '../core/pokedex';
import type { QuizKind } from '../core/quiz';
import { prefs } from '../storage/db';
import { Icon } from './components/Icon';

type Used = Partial<Record<QuizKind, number[]>>;
const KEY = 'quizUsedDex';

/** Pokédex numbers already used in videos of this quiz style. */
export const usedDex = (kind: QuizKind): number[] => prefs.get<Used>(KEY, {})[kind] ?? [];
/** Remember the Pokédex numbers that went into a video, so "skip ones I've used" leaves them out next time. */
export function rememberUsed(kind: QuizKind, nums: number[]): void {
  if (!nums.length) return;
  const all = prefs.get<Used>(KEY, {});
  all[kind] = [...new Set([...(all[kind] ?? []), ...nums])].sort((a, b) => a - b);
  prefs.set(KEY, all);
}
export function forgetUsed(kind: QuizKind): void {
  const all = prefs.get<Used>(KEY, {});
  delete all[kind];
  prefs.set(KEY, all);
}

export interface FillChoice {
  gen: number;
  count: number;
  order: 'random' | 'dex';
  /** Pokédex numbers to leave out (already used), or none. */
  skip: number[];
}

/** Pokémon each round uses, for the "left" count. */
const PER: Record<QuizKind, number> = { guess: 1, shiny: 1, detail: 1, fake: 4, odd: 4 };
const HINT: Partial<Record<QuizKind, string>> = {
  guess: 'Each round: the official picture, its name as the answer, and three other names from the same generation.',
  odd: 'Each round has one clear answer: three that share an exact typing (or evolve the same way), and one that doesn’t. The reveal note says the rule.',
  fake: 'Each round: three real shinies and one made-up recolour, with “FAKE RECOLOR” as the reveal note.',
  detail: 'Each round: the real picture and three copies with one small mistake each.',
};

export function GenFill({ kind, onFill, busy }: { kind: QuizKind; onFill: (c: FillChoice) => void; busy: boolean }) {
  const [gen, setGen] = useState(() => prefs.get<number>('quizFillGen', 2));
  const [count, setCount] = useState(5);
  const [order, setOrder] = useState<'random' | 'dex'>('random');
  const [skip, setSkip] = useState(true);
  const [used, setUsed] = useState(() => usedDex(kind));
  const per = PER[kind];
  const skipSet = new Set(skip ? used : []);
  const left = dexRange(gen).filter((n) => !skipSet.has(n)).length;
  const fill = () => {
    prefs.set('quizFillGen', gen);
    onFill({ gen, count, order, skip: skip ? used : [] });
  };
  return (
    <div className="gen-fill" role="group" aria-label="Fill rounds from a generation">
      <b>Fill rounds from a generation</b>
      <div className="gen-fill-row">
        <select className="input sm" value={gen} onChange={(e) => setGen(+e.target.value)} aria-label="Generation">
          <option value={0}>All generations</option>
          {GENERATIONS.map((g) => <option key={g.gen} value={g.gen}>Gen {g.gen} · {g.region} (#{g.from}–{g.to})</option>)}
        </select>
        <select className="input sm" value={count} onChange={(e) => setCount(+e.target.value)} aria-label="How many rounds">
          {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} round{n === 1 ? '' : 's'}</option>)}
        </select>
        {kind !== 'odd' && (
          <select className="input sm" value={order} onChange={(e) => setOrder(e.target.value as 'random' | 'dex')} aria-label="Order">
            <option value="random">Random</option>
            <option value="dex">Pokédex order</option>
          </select>
        )}
      </div>
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={skip} onChange={() => setSkip(!skip)} aria-label="Skip Pokémon I've already used" />
        <span>Skip ones I’ve already used <small className="faint">({used.length} used · {left} left{gen ? ` in Gen ${gen}` : ''})</small></span>
        {used.length > 0 && <button className="btn sm ghost" onClick={() => { forgetUsed(kind); setUsed([]); }}>Reset</button>}
      </label>
      {HINT[kind] && <small className="faint">{HINT[kind]}</small>}
      <button className="btn sm primary" disabled={busy || left < per} onClick={fill}>
        <Icon name="download" size={13} />{busy ? 'Filling…' : left < per ? 'None left — reset or pick another gen' : `Fill ${count} round${count === 1 ? '' : 's'}`}
      </button>
    </div>
  );
}
