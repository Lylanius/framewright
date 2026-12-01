/**
 * Rounds for the four-picture quizzes:
 *
 * - "Spot the real shiny": you add the normal picture and the real shiny; the
 *   app makes two decoy colourings.
 * - "Odd one out": you add the odd one out and three that match, plus an
 *   optional reveal note (e.g. "ONLY DRAGON-TYPE").
 *
 * Either way the four are shuffled into A–D, and pictures can be filled in by
 * Pokédex number instead of picking files: the artwork is downloaded once and
 * kept as an ordinary local picture.
 */
import { useRef } from 'react';
import { parseDex } from '../core/pokedex';
import { Icon } from './components/Icon';
import { fetchArtwork } from './pokedexFetch';
import { makeFakes } from './shinyFakes';

export type GridKind = 'shiny' | 'odd';

/** Sources, always in this order. Spot the shiny: normal, real shiny, decoy 1, decoy 2. Odd one out: the odd one, then three matches. */
export const SHINY_SOURCES = ['Normal', 'Real shiny', 'Decoy 1', 'Decoy 2'] as const;
export const ODD_SOURCES = ['Odd one out', 'Match 1', 'Match 2', 'Match 3'] as const;
const DEX_LABELS = ['Odd', 'Match 1', 'Match 2', 'Match 3'] as const;
const sourcesOf = (kind: GridKind) => (kind === 'shiny' ? SHINY_SOURCES : ODD_SOURCES);
/** Which source is the right answer: the real shiny, or the odd one out. */
const winnerSource = (kind: GridKind) => (kind === 'shiny' ? 1 : 0);

export interface ShinyDraft {
  id: number;
  files: (File | null)[]; // by source
  urls: (string | null)[];
  /** order[slot] = which source is shown in slot A, B, C, D. */
  order: number[];
  /** Decoys you picked yourself (kept when the other pictures change). Spot the shiny only. */
  own: boolean[];
  /** Pokédex numbers typed in (by source; spot the shiny uses the first). */
  dex: string[];
  /** Odd one out: shown with the winning card at the reveal. */
  note: string;
  busy?: boolean;
}
let seq = 1;
export function shuffled(): number[] {
  const a = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const blankShiny = (): ShinyDraft => ({
  id: seq++, files: [null, null, null, null], urls: [null, null, null, null], order: shuffled(), own: [false, false, false, false], dex: ['', '', '', ''], note: '',
});
export const blankOdd = blankShiny;
export const shinyReady = (r: ShinyDraft) => r.files.every(Boolean) && !r.busy;
export const oddReady = shinyReady;
export const shinyCorrect = (r: ShinyDraft) => r.order.indexOf(1);
export const oddCorrect = (r: ShinyDraft) => r.order.indexOf(0);
export const gridCorrect = (kind: GridKind, r: ShinyDraft) => r.order.indexOf(winnerSource(kind));

export function ShinyRounds({ kind = 'shiny', rounds, setRounds, firstRound, onActive, activeId, onError }: {
  kind?: GridKind;
  rounds: ShinyDraft[];
  setRounds: (fn: (rs: ShinyDraft[]) => ShinyDraft[]) => void;
  firstRound: number;
  onActive: (id: number) => void;
  activeId: number;
  onError: (msg: string) => void;
}) {
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const sources = sourcesOf(kind);
  const win = winnerSource(kind);
  const shiny = kind === 'shiny';
  const patch = (id: number, fn: (r: ShinyDraft) => ShinyDraft) => setRounds((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));
  /** Put pictures into sources (one undo-free state update, so several can land together). */
  const setFiles = (id: number, files: Record<number, File>, own?: boolean) => patch(id, (x) => {
    const next = { ...x, files: x.files.slice(), urls: x.urls.slice(), own: x.own.slice() };
    for (const [k, f] of Object.entries(files)) {
      const src = Number(k);
      if (next.urls[src]) URL.revokeObjectURL(next.urls[src]!);
      next.files[src] = f;
      next.urls[src] = URL.createObjectURL(f);
      next.own[src] = own ?? src >= 2;
    }
    return next;
  });
  // The latest rounds (async steps below look things up after the screen has updated).
  const latest = useRef(rounds);
  latest.current = rounds;
  const current = (id: number) => latest.current.find((r) => r.id === id);

  /** Spot the shiny: (re)make the decoys from the normal and real shiny pictures, keeping any you picked yourself. */
  const decoys = async (id: number, normal: File, real: File) => {
    const r = current(id);
    if (!r || (r.own[2] && r.own[3])) return;
    patch(id, (x) => ({ ...x, busy: true }));
    try {
      const fakes = await makeFakes(normal, real);
      const now = current(id);
      const put: Record<number, File> = {};
      fakes.forEach((fk, i) => { if (!now?.own[2 + i]) put[2 + i] = fk; });
      setFiles(id, put, false);
    } catch (e) { onError((e as Error).message); } finally { patch(id, (x) => ({ ...x, busy: false })); }
  };

  const pick = async (r: ShinyDraft, src: number, f: File) => {
    onActive(r.id);
    setFiles(r.id, { [src]: f });
    if (!shiny || src >= 2) return;
    // Once both real pictures are in, make the decoys (unless you chose your own).
    const now = current(r.id);
    const normal = src === 0 ? f : now?.files[0], real = src === 1 ? f : now?.files[1];
    if (normal && real) await decoys(r.id, normal, real);
  };

  // New random colours for the decoys the app made (ones you picked yourself stay).
  const reroll = async (r: ShinyDraft) => {
    if (!r.files[0] || !r.files[1]) return;
    onActive(r.id);
    await decoys(r.id, r.files[0], r.files[1]);
  };

  /** Fill pictures in from the Pokédex numbers typed for this round. */
  const fetchDex = async (r: ShinyDraft, i: number) => {
    onActive(r.id);
    const wanted = (shiny ? [r.dex[0]] : r.dex).map((v) => (v.trim() ? parseDex(v) : undefined));
    const bad = wanted.findIndex((n) => n === null);
    if (bad >= 0) { onError(`“${(shiny ? r.dex[0] : r.dex[bad]).trim()}” isn’t a Pokédex number — use a number like 25.`); return; }
    if (!wanted.some((n) => n)) { onError(shiny ? `Type a Pokédex number for round ${i + 1} first.` : `Type at least one Pokédex number for round ${i + 1} first.`); return; }
    patch(r.id, (x) => ({ ...x, busy: true }));
    try {
      if (shiny) {
        const id = wanted[0]!;
        const [normal, real] = await Promise.all([fetchArtwork(id), fetchArtwork(id, true)]);
        setFiles(r.id, { 0: normal, 1: real });
        patch(r.id, (x) => ({ ...x, busy: false }));
        await decoys(r.id, normal, real);
      } else {
        const got = await Promise.all(wanted.map((n) => (n ? fetchArtwork(n) : Promise.resolve(null))));
        const put: Record<number, File> = {};
        got.forEach((f, src) => { if (f) put[src] = f; });
        setFiles(r.id, put, true);
      }
    } catch (e) { onError((e as Error).message); } finally { patch(r.id, (x) => ({ ...x, busy: false })); }
  };

  const setDex = (r: ShinyDraft, src: number, v: string) => patch(r.id, (x) => ({ ...x, dex: x.dex.map((d, k) => (k === src ? v.replace(/[^\d#]/g, '').slice(0, 6) : d)) }));
  const dexInput = (r: ShinyDraft, i: number, src: number, label: string) => (
    <label key={src} className="dex-field">
      <span>{label}</span>
      <input className="input sm" inputMode="numeric" pattern="[0-9]*" placeholder="#" value={r.dex[src]} aria-label={`Round ${i + 1} ${shiny ? 'Pokédex number' : `${label} Pokédex number`}`}
        onChange={(e) => setDex(r, src, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void fetchDex(r, i); }} />
    </label>
  );

  return (
    <div className="quiz-rounds">
      {rounds.map((r, i) => (
        <div key={r.id} className={`quiz-round shiny-round${r.id === activeId && rounds.length > 1 ? ' previewing' : ''}`} onFocus={() => onActive(r.id)}>
          <div className="row wrap" style={{ rowGap: 4 }}><b style={{ whiteSpace: 'nowrap', flex: 'none' }}>Round {firstRound + i}</b>
            <span className="shiny-answer" style={{ whiteSpace: 'nowrap', flex: '1 0 auto' }}>{r.files[win] && <>{shiny ? 'Real shiny' : 'Odd one out'} is <b>{'ABCD'[gridCorrect(kind, r)]}</b></>}</span>
            <span className="row" style={{ gap: 2, marginLeft: 'auto' }}>
            {shiny && r.files[0] && r.files[1] && !(r.own[2] && r.own[3]) && <button className="btn sm ghost" disabled={r.busy} onClick={() => void reroll(r)} aria-label={`New decoy colours for round ${i + 1}`}>🎲 New colours</button>}
            <button className="btn sm ghost" onClick={() => { onActive(r.id); patch(r.id, (x) => ({ ...x, order: shuffled() })); }} aria-label={`Shuffle round ${i + 1}`}>Shuffle</button>
            {rounds.length > 1 && <button className="icon-btn sm" onClick={() => setRounds((rs) => rs.filter((x) => x.id !== r.id))} aria-label={`Remove round ${i + 1}`}><Icon name="trash" size={13} /></button>}
            </span>
          </div>
          <div className="dex-row" role="group" aria-label={`Auto-fill round ${i + 1} by Pokédex number`}>
            <span className="dex-title">Auto-fill by Pokédex #</span>
            <div className={`dex-inputs${shiny ? ' one' : ''}`}>
              {shiny ? dexInput(r, i, 0, 'Pokédex #') : DEX_LABELS.map((l, src) => dexInput(r, i, src, l))}
              <button className="btn sm" disabled={r.busy} onClick={() => void fetchDex(r, i)} aria-label={`Fetch round ${i + 1} from the Pokédex`}>
                <Icon name="download" size={13} />{r.busy ? 'Fetching…' : 'Fetch'}
              </button>
            </div>
          </div>
          <div className="shiny-slots">
            {sources.map((name, src) => (
              <div key={src} className="shiny-slot">
                <button className={`quiz-pic${src === win ? ' real' : ''}`} onClick={() => inputs.current.get(`${r.id}-${src}`)?.click()} aria-label={`${name} picture for round ${i + 1}`}>
                  {r.urls[src] ? <img src={r.urls[src]!} alt="" /> : !shiny || src < 2 ? <><Icon name="image" size={20} /><small>{r.busy ? 'Loading…' : 'Add'}</small></> : <small>{r.busy ? 'Making…' : 'Made for you'}</small>}
                  {r.urls[src] && <span className="shiny-letter">{'ABCD'[r.order.indexOf(src)]}</span>}
                </button>
                <small className={src === win ? 'shiny-name real' : 'shiny-name'}>{name}</small>
                <input ref={(el) => { if (el) inputs.current.set(`${r.id}-${src}`, el); }} type="file" accept="image/*" hidden aria-label={`Round ${i + 1} ${name.toLowerCase()} file`}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(r, src, f); }} />
              </div>
            ))}
          </div>
          {!shiny && (
            <input className="input" maxLength={32} value={r.note} placeholder="Reveal note (optional), e.g. ONLY DRAGON-TYPE" aria-label={`Round ${i + 1} reveal note`}
              onChange={(e) => { const v = e.target.value; patch(r.id, (x) => ({ ...x, note: v })); }} />
          )}
          <small className="faint">{shiny
            ? 'Add the normal one and the real shiny (or type a Pokédex number and tap Fetch) — two decoys in random colours are made for you (🎲 for different colours, or tap a decoy to use your own picture). The letters are shuffled; tap Shuffle for a different order.'
            : 'Add the odd one out and three that match (or type Pokédex numbers and tap Fetch). The reveal note shows on the winning card. The letters are shuffled; tap Shuffle for a different order.'}</small>
        </div>
      ))}
      <button className="btn" onClick={() => setRounds((rs) => [...rs, blankShiny()])}><Icon name="plus" size={14} />Add a round</button>
    </div>
  );
}
