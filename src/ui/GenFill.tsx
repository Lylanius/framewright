/**
 * "Fill rounds from a generation" — the same panel for every quiz style.
 * It only collects the choices; each quiz style decides what a round needs
 * (one Pokémon, four, or a trivia question) and fetches the pictures.
 *
 * Also keeps the list of Pokémon already used in videos, per quiz style, so
 * "Skip ones I've already used" carries on from the last video.
 */
import { useEffect, useState } from 'react';
import { dexRange, FUSION_MAX, GENERATIONS } from '../core/pokedex';
import type { QuizKind } from '../core/quiz';
import { prefs } from '../storage/db';
import { Icon } from './components/Icon';
import { helperOn, setHelperOn } from './fusionFetch';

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
/** Every quiz style's used Pokémon, as text you can keep somewhere safe. */
export function usedBackup(): string {
  return JSON.stringify({ framewrightUsed: 1, used: prefs.get<Used>(KEY, {}) });
}
/** Merge a backup (from usedBackup) back in. Returns how many Pokémon numbers it held, or null if it isn't a backup. */
export function restoreUsed(text: string): number | null {
  try {
    const data = JSON.parse(text) as { framewrightUsed?: number; used?: Used };
    if (!data || data.framewrightUsed !== 1 || typeof data.used !== 'object' || !data.used) return null;
    const all = prefs.get<Used>(KEY, {});
    let n = 0;
    for (const [k, list] of Object.entries(data.used)) {
      if (!Array.isArray(list)) continue;
      const top = k === 'fusion' ? 999_999 : 2000; // a fusion is remembered as one number: head × 1000 + body
      const nums = list.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= top);
      n += nums.length;
      const key = k as QuizKind;
      all[key] = [...new Set([...(all[key] ?? []), ...nums])].sort((a, b) => a - b);
    }
    prefs.set(KEY, all);
    return n;
  } catch { return null; }
}
/** Ask the browser to keep this device's saved data (so it isn't cleared when space runs low). Safe to call often. */
export function keepStorage(): void {
  try { void navigator.storage?.persist?.(); } catch { /* not available */ }
}

export interface FillChoice {
  gen: number;
  count: number;
  order: 'random' | 'dex';
  /** Pokédex numbers to leave out (already used), or none. */
  skip: number[];
}

/** Pokémon each round uses, for the "left" count. */
const PER: Record<QuizKind, number> = { guess: 1, shiny: 1, detail: 1, fake: 4, odd: 4, cry: 4, dex: 4, zoomout: 1, hilo: 2, fusion: 2 };
const HINT: Partial<Record<QuizKind, string>> = {
  guess: 'Each round: the official picture, its name as the answer, and three other names from the same generation.',
  odd: 'Each round has one clear answer: three that share an exact typing (or evolve the same way), and one that doesn’t. The reveal note says the rule.',
  fake: 'Each round: three real shinies and one made-up recolour, with “FAKE RECOLOR” as the reveal note.',
  detail: 'Each round: the real picture and three copies with one small mistake each.',
  cry: 'Each round: four pictures, with the first one’s cry (from PokéAPI) playing at the start and again halfway through the countdown. Its name is the reveal note.',
  zoomout: 'Each round: one picture that starts zoomed in (or blocky) and clears as the timer runs out, then its name.',
  hilo: 'Each round: two Pokémon and a stat where they aren’t tied (weight, height, speed or attack). Both values show at the reveal.',
  dex: 'Each round: four pictures and the first one’s Pokédex entry (under about 130 characters, its name replaced by _____).',
  fusion: 'Each round: a random head and body from Gen 1 and 2 (#1–251). The fused picture, both originals and their names are fetched for you.',
};

export function GenFill({ kind, onFill, busy }: { kind: QuizKind; onFill: (c: FillChoice) => void; busy: boolean }) {
  const [gen, setGen] = useState(() => prefs.get<number>('quizFillGen', 2));
  const [count, setCount] = useState(5);
  const [order, setOrder] = useState<'random' | 'dex'>('random');
  const [skip, setSkip] = useState(true);
  const [used, setUsed] = useState(() => usedDex(kind));
  const [backup, setBackup] = useState(false);
  const [pasted, setPasted] = useState('');
  const [note, setNote] = useState('');
  const [helper, setHelper] = useState(helperOn);
  useEffect(() => { keepStorage(); }, []);
  const per = PER[kind];
  const skipSet = new Set(skip ? used : []);
  // Fusions: any two different Pokémon from #1–251, so there are always plenty of pairings left.
  const fusion = kind === 'fusion';
  const left = fusion ? FUSION_MAX * (FUSION_MAX - 1) - skipSet.size : dexRange(gen).filter((n) => !skipSet.has(n)).length;
  const fill = () => {
    if (!fusion) prefs.set('quizFillGen', gen);
    onFill({ gen: fusion ? 0 : gen, count, order, skip: skip ? used : [] });
  };
  return (
    <div className="gen-fill" role="group" aria-label="Fill rounds from a generation">
      <b>Fill rounds from a generation</b>
      <div className="gen-fill-row">
        {fusion ? <span className="input sm" style={{ display: 'inline-flex', alignItems: 'center' }}>Gen 1 &amp; 2 (#1–{FUSION_MAX})</span> : (
          <select className="input sm" value={gen} onChange={(e) => setGen(+e.target.value)} aria-label="Generation">
            <option value={0}>All generations</option>
            {GENERATIONS.map((g) => <option key={g.gen} value={g.gen}>Gen {g.gen} · {g.region} (#{g.from}–{g.to})</option>)}
          </select>
        )}
        <select className="input sm" value={count} onChange={(e) => setCount(+e.target.value)} aria-label="How many rounds">
          {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} round{n === 1 ? '' : 's'}</option>)}
        </select>
        {kind !== 'odd' && !fusion && (
          <select className="input sm" value={order} onChange={(e) => setOrder(e.target.value as 'random' | 'dex')} aria-label="Order">
            <option value="random">Random</option>
            <option value="dex">Pokédex order</option>
          </select>
        )}
      </div>
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={skip} onChange={() => setSkip(!skip)} aria-label="Skip Pokémon I've already used" />
        <span>{fusion ? 'Skip fusions I’ve already used' : 'Skip ones I’ve already used'} <small className="faint">({fusion ? `${used.length} fusion${used.length === 1 ? '' : 's'} used` : `${used.length} used · ${left} left${gen ? ` in Gen ${gen}` : ''}`})</small></span>
        {used.length > 0 && <button className="btn sm ghost" onClick={() => { forgetUsed(kind); setUsed([]); }}>Reset</button>}
        <button className="btn sm ghost" onClick={() => { setBackup(!backup); setNote(''); }} aria-expanded={backup}>Backup</button>
      </label>
      {backup && (
        <div className="gen-backup">
          <small className="faint">Your used-Pokémon lists (every quiz style) are saved on this device and survive closing or refreshing. To keep a safe copy, copy this text somewhere; to bring it back, paste it below.</small>
          <textarea className="input sm" readOnly rows={2} value={usedBackup()} onFocus={(e) => e.target.select()} aria-label="Used Pokémon backup" />
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(usedBackup()).then(() => setNote('Copied.'), () => setNote('Couldn’t copy — select the text and copy it.')); }}>Copy backup</button>
            <input className="input sm grow" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste a backup here" aria-label="Paste a used Pokémon backup" />
            <button className="btn sm" disabled={!pasted.trim()} onClick={() => {
              const n = restoreUsed(pasted.trim());
              if (n === null) setNote('That doesn’t look like a Framewright backup.');
              else { setUsed(usedDex(kind)); setPasted(''); setNote(`Restored ${n} Pokémon.`); }
            }}>Restore</button>
          </div>
          {note && <small role="status">{note}</small>}
        </div>
      )}
      {HINT[kind] && <small className="faint">{HINT[kind]}</small>}
      {kind === 'fusion' && (
        <label className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={helper} onChange={() => { setHelper(!helper); setHelperOn(!helper); }} aria-label="Use the image helper if a sprite site blocks direct loading" />
          <span>If a sprite site won’t let the app copy its pictures, use the free wsrv.nl image helper <small className="faint">(only the public sprite address is sent — never your own pictures or videos)</small></span>
        </label>
      )}
      <button className="btn sm primary" disabled={busy || left < per} onClick={fill}>
        <Icon name="download" size={13} />{busy ? 'Filling…' : left < per ? 'None left — reset or pick another gen' : `Fill ${count} round${count === 1 ? '' : 's'}`}
      </button>
    </div>
  );
}
