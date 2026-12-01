/**
 * Rounds for the four-picture quizzes. Each shows four pictures shuffled into
 * A–D; one is the answer.
 *
 * - Spot the real shiny: the normal picture and the real shiny; two decoy colourings are made for you.
 * - Odd one out: the odd one out and three that match.
 * - Spot the fake shiny: three real shinies and one fake — a fan-style recolour made for you.
 * - Detail detective: the real picture; three copies, each with one small mistake, are made for you.
 *
 * Pictures can be filled in by Pokédex number (downloaded once and kept as
 * ordinary local pictures), and whole videos' worth of rounds can be filled
 * from a generation, skipping Pokémon you've already used.
 */
import { useRef, useState } from 'react';
import { GENERATIONS, parseDex, pickDex } from '../core/pokedex';
import type { MarkBox } from '../core/quiz';
import { prefs } from '../storage/db';
import { Icon } from './components/Icon';
import { makeDetailFiles } from './detailFakes';
import { fetchArtwork } from './pokedexFetch';
import { makeFakes } from './shinyFakes';

export type GridKind = 'shiny' | 'odd' | 'fake' | 'detail';

interface KindSpec {
  /** Picture slots, always in this order. */
  sources: readonly string[];
  /** Pokédex number boxes (one = a single Pokémon for the round). */
  dex: readonly string[];
  /** Which slot is the right answer. */
  winner: number;
  /** Slots the app makes for you. */
  auto: readonly number[];
  answer: string;
  reroll: string | null;
  note: string;
  /** Can rounds be filled from a generation? */
  genFill: boolean;
  help: string;
}

export const KINDS: Record<GridKind, KindSpec> = {
  shiny: {
    sources: ['Normal', 'Real shiny', 'Decoy 1', 'Decoy 2'], dex: ['Pokédex #'], winner: 1, auto: [2, 3], answer: 'Real shiny', reroll: '🎲 New colours',
    note: 'Reveal note (optional)', genFill: true,
    help: 'Add the normal one and the real shiny (or type a Pokédex number and tap Fetch) — two decoys in random colours are made for you (🎲 for different colours, or tap a decoy to use your own picture).',
  },
  odd: {
    sources: ['Odd one out', 'Match 1', 'Match 2', 'Match 3'], dex: ['Odd', 'Match 1', 'Match 2', 'Match 3'], winner: 0, auto: [], answer: 'Odd one out', reroll: null,
    note: 'Reveal note (optional), e.g. ONLY DRAGON-TYPE', genFill: false,
    help: 'Add the odd one out and three that match (or type Pokédex numbers and tap Fetch). The reveal note shows on the winning card.',
  },
  fake: {
    sources: ['Fake', 'Shiny 1', 'Shiny 2', 'Shiny 3'], dex: ['Fake', 'Shiny 1', 'Shiny 2', 'Shiny 3'], winner: 0, auto: [0], answer: 'Fake', reroll: '🎲 New fake',
    note: 'Reveal note (optional), e.g. FAN RECOLOUR', genFill: true,
    help: 'Type four Pokédex numbers and tap Fetch: three come in their real shiny colours, and the “Fake” one gets a made-up recolour that isn’t its real shiny. (Or add your own pictures — a picture in the Fake slot is used as it is.)',
  },
  detail: {
    sources: ['Real', 'Edit 1', 'Edit 2', 'Edit 3'], dex: ['Pokédex #'], winner: 0, auto: [1, 2, 3], answer: 'Real one', reroll: '🎲 New edits',
    note: 'Reveal note (optional), e.g. THE REAL ONE', genFill: true,
    help: 'Add the real picture (or type a Pokédex number and tap Fetch) — three copies with one small mistake each are made for you (a marking in the wrong colour, or missing). The mistakes are circled at the reveal.',
  },
};

/** Spot the shiny's slot names (kept for older callers). */
export const SHINY_SOURCES = KINDS.shiny.sources;
export const ODD_SOURCES = KINDS.odd.sources;

export interface ShinyDraft {
  id: number;
  files: (File | null)[]; // by source
  urls: (string | null)[];
  /** order[slot] = which source is shown in slot A, B, C, D. */
  order: number[];
  /** Slots you filled yourself (the app won't replace them). */
  own: boolean[];
  /** Pokédex numbers typed in (by box). */
  dex: string[];
  /** Shown with the winning card at the reveal. */
  note: string;
  /** Detail detective: where each source's mistake is. */
  marks: (MarkBox | null)[];
  /** Spot the fake: the fake's Pokémon (normal + real shiny), to make a recolour that isn't its real shiny. */
  base?: { normal: File; shiny: File } | null;
  /** Pokédex numbers this round's pictures came from (remembered once the video is made). */
  fetched: number[];
  busy?: boolean;
}
let seq = 1;
export function shuffled(): number[] {
  const a = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const blankShiny = (dex: string[] = ['', '', '', '']): ShinyDraft => ({
  id: seq++, files: [null, null, null, null], urls: [null, null, null, null], order: shuffled(), own: [false, false, false, false],
  dex: [...dex, '', '', '', ''].slice(0, 4), note: '', marks: [null, null, null, null], base: null, fetched: [],
});
export const blankOdd = () => blankShiny();
export const shinyReady = (r: ShinyDraft) => r.files.every(Boolean) && !r.busy;
export const oddReady = shinyReady;
export const shinyCorrect = (r: ShinyDraft) => r.order.indexOf(1);
export const oddCorrect = (r: ShinyDraft) => r.order.indexOf(0);
export const gridCorrect = (kind: GridKind, r: ShinyDraft) => r.order.indexOf(KINDS[kind].winner);
/** Detail detective marks in the order shown (A–D). */
export const gridMarks = (r: ShinyDraft) => r.order.map((src) => r.marks[src] ?? null);
const isEmpty = (r: ShinyDraft) => !r.files.some(Boolean) && !r.dex.some((d) => d.trim());

/* ---------------- Pokémon already used in videos (per quiz type) ---------------- */

type Used = Partial<Record<GridKind, number[]>>;
export const usedDex = (kind: GridKind): number[] => prefs.get<Used>('quizUsedDex', {})[kind] ?? [];
/** Remember the Pokédex numbers that went into a video, so "skip ones I've used" leaves them out next time. */
export function rememberUsed(kind: GridKind, nums: number[]): void {
  if (!nums.length) return;
  const all = prefs.get<Used>('quizUsedDex', {});
  all[kind] = [...new Set([...(all[kind] ?? []), ...nums])].sort((a, b) => a - b);
  prefs.set('quizUsedDex', all);
}
function forgetUsed(kind: GridKind): void {
  const all = prefs.get<Used>('quizUsedDex', {});
  delete all[kind];
  prefs.set('quizUsedDex', all);
}

/* ---------------- fill rounds from a generation ---------------- */

function GenFill({ kind, onFill, busy }: { kind: GridKind; onFill: (nums: number[][]) => void; busy: boolean }) {
  const [gen, setGen] = useState(() => prefs.get<number>('quizFillGen', 2));
  const [count, setCount] = useState(5);
  const [order, setOrder] = useState<'random' | 'dex'>('random');
  const [skip, setSkip] = useState(true);
  const [used, setUsed] = useState(() => usedDex(kind));
  const per = kind === 'fake' ? 4 : 1;
  const left = pickDex(gen, 99999, skip ? used : []).length;
  const fill = () => {
    prefs.set('quizFillGen', gen);
    const nums = pickDex(gen, count * per, skip ? used : [], order);
    const rounds: number[][] = [];
    for (let i = 0; i + per <= nums.length; i += per) rounds.push(nums.slice(i, i + per));
    onFill(rounds);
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
        <select className="input sm" value={order} onChange={(e) => setOrder(e.target.value as 'random' | 'dex')} aria-label="Order">
          <option value="random">Random</option>
          <option value="dex">Pokédex order</option>
        </select>
      </div>
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={skip} onChange={() => setSkip(!skip)} aria-label="Skip Pokémon I've already used" />
        <span>Skip ones I’ve already used <small className="faint">({used.length} used · {left} left{gen ? ` in Gen ${gen}` : ''})</small></span>
        {used.length > 0 && <button className="btn sm ghost" onClick={() => { forgetUsed(kind); setUsed([]); }}>Reset</button>}
      </label>
      <button className="btn sm primary" disabled={busy || left < per} onClick={fill}>
        <Icon name="download" size={13} />{left < per ? 'None left — reset or pick another gen' : `Fill ${count} round${count === 1 ? '' : 's'}`}
      </button>
    </div>
  );
}

/* ---------------- the rounds ---------------- */

export function ShinyRounds({ kind = 'shiny', rounds, setRounds, firstRound, onActive, activeId, onError }: {
  kind?: GridKind;
  rounds: ShinyDraft[];
  setRounds: (fn: (rs: ShinyDraft[]) => ShinyDraft[]) => void;
  firstRound: number;
  onActive: (id: number) => void;
  activeId: number;
  onError: (msg: string) => void;
}) {
  const spec = KINDS[kind];
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const [filling, setFilling] = useState(false);
  // The latest rounds (async steps below look things up after the screen has updated).
  const latest = useRef(rounds);
  latest.current = rounds;
  const current = (id: number) => latest.current.find((r) => r.id === id);
  const patch = (id: number, fn: (r: ShinyDraft) => ShinyDraft) => setRounds((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));
  /** Put pictures into slots (several can land together). `own` = you chose them. */
  const setFiles = (id: number, files: Record<number, File>, own: boolean, marks?: Record<number, MarkBox | null>) => patch(id, (x) => {
    const next = { ...x, files: x.files.slice(), urls: x.urls.slice(), own: x.own.slice(), marks: x.marks.slice() };
    for (const [k, f] of Object.entries(files)) {
      const src = Number(k);
      if (next.urls[src]) URL.revokeObjectURL(next.urls[src]!);
      next.files[src] = f;
      next.urls[src] = URL.createObjectURL(f);
      next.own[src] = own;
      next.marks[src] = marks?.[src] ?? null;
    }
    return next;
  });
  const setBusy = (id: number, busy: boolean) => patch(id, (x) => ({ ...x, busy }));

  /**
   * (Re)make the slots the app makes for you, keeping any you filled yourself.
   * `known` passes in pictures just set (the screen may not have caught up yet);
   * `free` slots count as made-for-you even if you'd filled them before.
   */
  const makeAuto = async (id: number, known: { files?: Record<number, File>; base?: { normal: File; shiny: File }; free?: number[] } = {}) => {
    const r = current(id);
    if (!r || !spec.auto.length) return;
    const file = (s: number) => known.files?.[s] ?? r.files[s];
    const mine = (s: number) => known.free?.includes(s) || !current(id)?.own[s];
    if (!spec.auto.some(mine)) return;
    const base = known.base ?? r.base;
    setBusy(id, true);
    try {
      const normal = file(0), real = file(1);
      if (kind === 'shiny' && normal && real) {
        const fakes = await makeFakes(normal, real);
        const put: Record<number, File> = {};
        fakes.forEach((fk, i) => { if (mine(2 + i)) put[2 + i] = fk; });
        setFiles(id, put, false);
      } else if (kind === 'fake' && base && mine(0)) {
        const [fk] = await makeFakes(base.normal, base.shiny);
        setFiles(id, { 0: new File([fk], fk.name.replace(/decoy \d/, 'fake'), { type: fk.type }) }, false);
      } else if (kind === 'detail' && normal) {
        const { files, marks } = await makeDetailFiles(normal);
        const put: Record<number, File> = {}, at: Record<number, MarkBox> = {};
        files.forEach((f, i) => { if (mine(1 + i)) { put[1 + i] = f; at[1 + i] = marks[i]; } });
        setFiles(id, put, false, at);
      }
    } catch (e) { onError((e as Error).message); } finally { setBusy(id, false); }
  };

  const pick = async (r: ShinyDraft, src: number, f: File) => {
    onActive(r.id);
    setFiles(r.id, { [src]: f }, true);
    // A new real picture means new made-for-you ones (but a picture you put in a made-for-you slot is kept).
    if ((kind === 'shiny' && src < 2) || (kind === 'detail' && src === 0)) await makeAuto(r.id, { files: { [src]: f } });
    if (kind === 'fake' && src === 0) patch(r.id, (x) => ({ ...x, base: null }));
  };

  /** Fill pictures in from the Pokédex numbers typed for a round. */
  const fetchDex = async (r: ShinyDraft, i: number) => {
    onActive(r.id);
    const one = spec.dex.length === 1;
    const wanted = r.dex.slice(0, spec.dex.length).map((v) => (v.trim() ? parseDex(v) : undefined));
    const bad = wanted.findIndex((n) => n === null);
    if (bad >= 0) { onError(`“${r.dex[bad].trim()}” isn’t a Pokédex number — use a number like 25.`); return; }
    if (!wanted.some((n) => n)) { onError(one ? `Type a Pokédex number for round ${i + 1} first.` : `Type at least one Pokédex number for round ${i + 1} first.`); return; }
    setBusy(r.id, true);
    try {
      const nums = wanted.filter((n): n is number => !!n);
      let known: Parameters<typeof makeAuto>[1] = {};
      if (kind === 'shiny') {
        const [normal, real] = await Promise.all([fetchArtwork(nums[0]), fetchArtwork(nums[0], true)]);
        setFiles(r.id, { 0: normal, 1: real }, false);
        known = { files: { 0: normal, 1: real } };
      } else if (kind === 'detail') {
        const real = await fetchArtwork(nums[0]);
        setFiles(r.id, { 0: real }, false);
        known = { files: { 0: real } };
      } else if (kind === 'odd') {
        const got = await Promise.all(wanted.map((n) => (n ? fetchArtwork(n) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        got.forEach((f, src) => { if (f) put[src] = f; });
        setFiles(r.id, put, true);
      } else {
        // Spot the fake: real shinies for slots 1–3; the fake's Pokémon in both colours, to make a recolour from.
        const [fakeN, ...rest] = wanted;
        const shinies = await Promise.all(rest.map((n) => (n ? fetchArtwork(n, true) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        shinies.forEach((f, k) => { if (f) put[1 + k] = f; });
        setFiles(r.id, put, true);
        if (fakeN) {
          const [normal, shiny] = await Promise.all([fetchArtwork(fakeN), fetchArtwork(fakeN, true)]);
          patch(r.id, (x) => ({ ...x, base: { normal, shiny }, own: x.own.map((o, k) => (k === 0 ? false : o)) }));
          known = { base: { normal, shiny }, free: [0] };
        }
      }
      patch(r.id, (x) => ({ ...x, fetched: [...new Set([...x.fetched, ...nums])] }));
      setBusy(r.id, false);
      await makeAuto(r.id, known);
    } catch (e) { onError((e as Error).message); } finally { setBusy(r.id, false); }
  };

  /** Make rounds from Pokédex numbers (one list per round) and fetch them all. */
  const fill = async (lists: number[][]) => {
    if (!lists.length) return;
    const fresh = lists.map((nums) => blankShiny(nums.map(String)));
    // Replace the round(s) still empty; keep any you've started.
    setRounds((rs) => [...rs.filter((r) => !isEmpty(r)), ...fresh]);
    latest.current = [...latest.current.filter((r) => !isEmpty(r)), ...fresh];
    setFilling(true);
    try {
      for (const [k, r] of fresh.entries()) await fetchDex(r, latest.current.indexOf(r) >= 0 ? latest.current.indexOf(r) : k);
    } finally { setFilling(false); }
  };

  const setDex = (r: ShinyDraft, box: number, v: string) => patch(r.id, (x) => ({ ...x, dex: x.dex.map((d, k) => (k === box ? v.replace(/[^\d#]/g, '').slice(0, 6) : d)) }));
  const one = spec.dex.length === 1;
  const dexInput = (r: ShinyDraft, i: number, box: number, label: string) => (
    <label key={box} className="dex-field">
      <span>{label}</span>
      <input className="input sm" inputMode="numeric" pattern="[0-9]*" placeholder="#" value={r.dex[box]} aria-label={`Round ${i + 1} ${one ? 'Pokédex number' : `${label} Pokédex number`}`}
        onChange={(e) => setDex(r, box, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void fetchDex(r, i); }} />
    </label>
  );

  return (
    <div className="quiz-rounds">
      {spec.genFill && <GenFill key={kind} kind={kind} busy={filling} onFill={(l) => void fill(l)} />}
      {rounds.map((r, i) => (
        <div key={r.id} className={`quiz-round shiny-round${r.id === activeId && rounds.length > 1 ? ' previewing' : ''}`} onFocus={() => onActive(r.id)}>
          <div className="row wrap" style={{ rowGap: 4 }}><b style={{ whiteSpace: 'nowrap', flex: 'none' }}>Round {firstRound + i}</b>
            <span className="shiny-answer" style={{ whiteSpace: 'nowrap', flex: '1 0 auto' }}>{r.files[spec.winner] && <>{spec.answer} is <b>{'ABCD'[gridCorrect(kind, r)]}</b></>}</span>
            <span className="row" style={{ gap: 2, marginLeft: 'auto' }}>
              {spec.reroll && spec.auto.some((s) => !r.own[s]) && (kind === 'fake' ? r.base : kind === 'shiny' ? r.files[0] && r.files[1] : r.files[0]) && (
                <button className="btn sm ghost" disabled={r.busy} onClick={() => { onActive(r.id); void makeAuto(r.id); }} aria-label={`${spec.reroll.replace('🎲 ', '')} for round ${i + 1}`}>{spec.reroll}</button>
              )}
              <button className="btn sm ghost" onClick={() => { onActive(r.id); patch(r.id, (x) => ({ ...x, order: shuffled() })); }} aria-label={`Shuffle round ${i + 1}`}>Shuffle</button>
              {rounds.length > 1 && <button className="icon-btn sm" onClick={() => setRounds((rs) => rs.filter((x) => x.id !== r.id))} aria-label={`Remove round ${i + 1}`}><Icon name="trash" size={13} /></button>}
            </span>
          </div>
          <div className="dex-row" role="group" aria-label={`Auto-fill round ${i + 1} by Pokédex number`}>
            <span className="dex-title">Auto-fill by Pokédex #</span>
            <div className={`dex-inputs${one ? ' one' : ''}`}>
              {spec.dex.map((l, box) => dexInput(r, i, box, l))}
              <button className="btn sm" disabled={r.busy} onClick={() => void fetchDex(r, i)} aria-label={`Fetch round ${i + 1} from the Pokédex`}>
                <Icon name="download" size={13} />{r.busy ? 'Fetching…' : 'Fetch'}
              </button>
            </div>
          </div>
          <div className="shiny-slots">
            {spec.sources.map((name, src) => (
              <div key={src} className="shiny-slot">
                <button className={`quiz-pic${src === spec.winner ? ' real' : ''}`} onClick={() => inputs.current.get(`${r.id}-${src}`)?.click()} aria-label={`${name} picture for round ${i + 1}`}>
                  {r.urls[src] ? <img src={r.urls[src]!} alt="" />
                    : spec.auto.includes(src) ? <small>{r.busy ? 'Making…' : 'Made for you'}</small>
                      : <><Icon name="image" size={20} /><small>{r.busy ? 'Loading…' : 'Add'}</small></>}
                  {r.urls[src] && <span className="shiny-letter">{'ABCD'[r.order.indexOf(src)]}</span>}
                </button>
                <small className={src === spec.winner ? 'shiny-name real' : 'shiny-name'}>{name}</small>
                <input ref={(el) => { if (el) inputs.current.set(`${r.id}-${src}`, el); }} type="file" accept="image/*" hidden aria-label={`Round ${i + 1} ${name.toLowerCase()} file`}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(r, src, f); }} />
              </div>
            ))}
          </div>
          <input className="input" maxLength={32} value={r.note} placeholder={spec.note} aria-label={`Round ${i + 1} reveal note`}
            onChange={(e) => { const v = e.target.value; patch(r.id, (x) => ({ ...x, note: v })); }} />
          <small className="faint">{spec.help} The letters are shuffled; tap Shuffle for a different order.</small>
        </div>
      ))}
      <button className="btn" onClick={() => setRounds((rs) => [...rs, blankShiny()])}><Icon name="plus" size={14} />Add a round</button>
    </div>
  );
}
