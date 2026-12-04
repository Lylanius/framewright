/** Quiz maker dialog: questions in → finished quiz rounds on the timeline. */
import { useEffect, useRef, useState } from 'react';
import { buildQuiz, DEFAULT_QUIZ, isGridKind, MILESTONE_MIN_ROUNDS, QUIZ_TITLES, quizLength, RAMP_MIN_ROUNDS, type HideMode, type QuizKind, type QuizOptions, type QuizRound } from '../core/quiz';
import { MUSIC, musicFile, type MusicId } from '../core/music';
import { formatStat, HILO_QUESTIONS } from '../core/pokeExtras';
import { SFX, sfxFile } from '../core/sfx';
import { formatShort } from '../core/time';
import type { MediaItem } from '../core/types';
import { Dialog, PropRow, Seg } from './components/Controls';
import { Icon } from './components/Icon';
import { QuizPreview } from './QuizPreview';
import { suggestFocus } from './quizFocus';
import { blankFor, draftReady, fusionSources, gridCorrect, gridMarks, KINDS, ShinyRounds, type GridKind, type ShinyDraft } from './ShinyRounds';
import { GenFill, rememberUsed, type FillChoice } from './GenFill';
import { dexRange, pickDex } from '../core/pokedex';
import { genOf, pickDistractors, type TypeTable } from '../core/pokeTrivia';
import { species, typeTable } from './pokeapi';
import { fetchArtwork } from './pokedexFetch';
import { saveThumbnail } from './thumbnail';
import { VoiceRecorder } from './VoiceRecorder';
import { ZoomEditor } from './ZoomEditor';
import { useApp, useTime } from './store';

interface Draft {
  id: number; file: File | null; url: string | null; answers: string[]; correct: number;
  /** Zoomed-in question: point to zoom on (0..1), whether the app chose it, and the picture's size. */
  focus?: { x: number; y: number }; autoFocus?: boolean; size?: { w: number; h: number };
  /** This round's own zoom, once you've set it in the close-up editor. */
  zoom?: number;
  /** Pokédex number, when the round was filled from a generation (remembered once the video is made). */
  dex?: number;
  busy?: boolean;
}
let seq = 1;
const blank = (): Draft => ({ id: seq++, file: null, url: null, answers: ['', '', '', ''], correct: 0 });

const PIC_BOX = 110;

/** Picture thumbnail showing the chosen close-up; tap it to open the close-up editor. */
function ZoomThumb({ r, zoom, index, onEdit, onChange }: { r: Draft; zoom: number; index: number; onEdit: () => void; onChange: () => void }) {
  const w = r.size?.w ?? 1, h = r.size?.h ?? 1;
  const k = Math.min(PIC_BOX / w, PIC_BOX / h), dw = w * k, dh = h * k, ox = (PIC_BOX - dw) / 2, oy = (PIC_BOX - dh) / 2;
  const f = r.focus ?? { x: 0.5, y: 0.5 };
  const z = r.zoom ?? zoom;
  const side = (Math.min(w, h) / z) * k;
  const cx = Math.min(ox + dw - side / 2, Math.max(ox + side / 2, ox + f.x * dw)), cy = Math.min(oy + dh - side / 2, Math.max(oy + side / 2, oy + f.y * dh));
  return (
    <div className="quiz-pic-col">
      <button className="quiz-pic zoom-pick" onClick={onEdit} aria-label={`Choose close-up for round ${index + 1}`} title="Choose the part to zoom in on">
        <img src={r.url!} alt="" draggable={false} />
        <span className="zoom-dim" style={{ background: `radial-gradient(circle at ${cx}px ${cy}px, transparent ${side / 2}px, rgba(0,0,0,0.55) ${side / 2 + 1}px)` }} />
        <span className="zoom-spot" style={{ left: cx - side / 2, top: cy - side / 2, width: side, height: side }} />
        <span className="zoom-badge">{z.toFixed(1)}×</span>
      </button>
      <button className="btn sm primary" onClick={onEdit}><Icon name="zoomIn" size={13} />Close-up</button>
      <button className="btn sm ghost" onClick={onChange}>Change picture</button>
    </div>
  );
}

let playing: HTMLAudioElement | null = null;
function playFile(f: Blob) {
  playing?.pause();
  const url = URL.createObjectURL(f);
  playing = new Audio(url);
  playing.onended = () => URL.revokeObjectURL(url);
  void playing.play().catch(() => URL.revokeObjectURL(url));
}
/** "Hear it": the chosen music, repeating, at the chosen volume, until stopped. */
let playingMusic: HTMLAudioElement | null = null;
const musicCache = new Map<string, File>();
function stopMusic(): void {
  if (!playingMusic) return;
  playingMusic.pause();
  URL.revokeObjectURL(playingMusic.src);
  playingMusic = null;
}
function playMusic(f: Blob, volume: number): void {
  stopMusic();
  const a = new Audio(URL.createObjectURL(f));
  a.loop = true;
  a.volume = Math.min(1, volume);
  playingMusic = a;
  void a.play().catch(() => stopMusic());
}
const builtInMusic = (id: MusicId): File => {
  let f = musicCache.get(id);
  if (!f) { f = musicFile(MUSIC.find((m) => m.id === id)!); musicCache.set(id, f); }
  return f;
};
const playSfx = (id: string) => { const d = SFX.find((x) => x.id === id); if (d) playFile(sfxFile(d)); };

export function QuizMaker({ onClose }: { onClose: () => void }) {
  const { importFiles, apply, toast } = useApp();
  // The end card is on for wide (YouTube) videos and off for tall ones, so Shorts loop cleanly.
  const [opts, setOpts] = useState(() => {
    const st = useApp.getState().project?.settings;
    return { ...DEFAULT_QUIZ, kind: 'guess' as QuizKind, sounds: true, endScreen: !!st && st.width > st.height * 1.2 };
  });
  // Every quiz type except Who's that? keeps its own rounds.
  const [allGrid, setAllGrid] = useState<Record<GridKind, ShinyDraft[]>>(() => Object.fromEntries((Object.keys(KINDS) as GridKind[]).map((k) => [k, [blankFor(k)]])) as Record<GridKind, ShinyDraft[]>);
  const isShiny = opts.kind !== 'guess';
  const gridKind: GridKind = isShiny ? opts.kind as GridKind : 'shiny';
  const gridRounds = allGrid[gridKind];
  const setGridRounds = (fn: (rs: ShinyDraft[]) => ShinyDraft[]) => setAllGrid((a) => ({ ...a, [gridKind]: fn(a[gridKind]) }));
  const [rounds, setRounds] = useState<Draft[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<number | null>(null); // round shown in the preview
  const [editing, setEditing] = useState<number | null>(null); // round whose close-up is open
  const [voice, setVoice] = useState<File | null>(null); // optional intro voice / sound
  const voiceRef = useRef<HTMLInputElement>(null);
  const [customMusic, setCustomMusic] = useState<File | null>(null); // the music file you chose yourself
  const [hearing, setHearing] = useState(false);
  const musicRef = useRef<HTMLInputElement>(null);
  useEffect(() => stopMusic, []); // silence when the dialog closes
  useEffect(() => { if (playingMusic) playingMusic.volume = Math.min(1, opts.musicVolume ?? 0.18); }, [opts.musicVolume]);
  const [roundText, setRoundText] = useState<string | null>(null); // what's typed in "from", so the box can be emptied while typing
  const settings = useApp((s) => s.project?.settings);
  const { sounds: _s, ...look } = opts; void _s;
  const fileRefs = useRef(new Map<number, HTMLInputElement>());
  useEffect(() => () => rounds.forEach((r) => r.url && URL.revokeObjectURL(r.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<typeof opts>) => setOpts({ ...opts, ...patch });
  // Spots the app chose itself are re-picked for the new zoom; ones you chose stay put.
  const refocus = (zoom: number) => rounds.forEach((r) => {
    if (!r.autoFocus || !r.url || r.zoom) return;
    const img = new Image();
    img.onload = () => setRounds((rs) => rs.map((x) => (x.id === r.id && x.autoFocus ? { ...x, focus: suggestFocus(img, zoom) } : x)));
    img.src = r.url;
  });
  const upd = (id: number, patch: Partial<Draft>) => { setActive(id); setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r))); };
  /** Put a picture in a round: works out its size and a good close-up spot. */
  const setPicture = (id: number, f: File, extra: Partial<Draft> = {}) => {
    const old = rounds.find((r) => r.id === id)?.url;
    if (old) URL.revokeObjectURL(old);
    const url = URL.createObjectURL(f);
    upd(id, { file: f, url, focus: undefined, autoFocus: true, size: undefined, ...extra });
    const img = new Image();
    img.onload = () => upd(id, { size: { w: img.naturalWidth, h: img.naturalHeight }, focus: suggestFocus(img, opts.zoom), autoFocus: true });
    img.src = url;
  };
  const [filling, setFilling] = useState(false);
  /**
   * Who's that? from a generation: each round gets the official picture, the
   * Pokémon's name as the right answer, and three other names from the same
   * generation (ones that share a type, where possible) in a random order.
   */
  const fillGuess = async (c: FillChoice) => {
    const ids = pickDex(c.gen, c.count, c.skip, c.order);
    const where = c.gen ? `Gen ${c.gen}` : 'any generation';
    if (!ids.length) { toast(`No Pokémon left in ${where}. Tap Reset or pick another generation.`, 'error'); return; }
    if (ids.length < c.count) toast(`Only ${ids.length} left in ${where}.`);
    setFilling(true);
    const fresh = ids.map((dex) => ({ ...blank(), dex, busy: true }));
    setRounds((rs) => [...rs.filter((r) => r.file || r.answers.some((a) => a.trim())), ...fresh]);
    // Types make the wrong answers fairer; without them (offline?) they're picked at random.
    let types: TypeTable | null = null;
    try { types = await typeTable(); } catch { types = null; }
    try {
      for (const r of fresh) {
        const id = r.dex!;
        try {
          const [file, me] = await Promise.all([fetchArtwork(id), species(id)]);
          const others = pickDistractors(id, dexRange(c.gen || genOf(id)), types);
          const names = (await Promise.all(others.map((o) => species(o).then((x) => x.name).catch(() => null)))).filter((n): n is string => !!n && n !== me.name);
          const answers = [me.name, ...names];
          for (let i = answers.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [answers[i], answers[j]] = [answers[j], answers[i]]; }
          setPicture(r.id, file, { answers: [...answers, '', '', '', ''].slice(0, 4), correct: answers.indexOf(me.name), busy: false });
        } catch (e) {
          toast((e as Error).message, 'error');
          setRounds((rs) => rs.filter((x) => x.id !== r.id || x.file));
        }
      }
    } finally {
      setFilling(false);
      setRounds((rs) => { const left = rs.map((x) => (x.busy ? { ...x, busy: false } : x)); return left.length ? left : [blank()]; });
    }
  };
  const shownIndex = Math.max(0, rounds.findIndex((r) => r.id === active));
  const shown = rounds[shownIndex] ?? rounds[0];
  const ready = rounds.filter((r) => r.file && !r.busy && r.answers.filter((a) => a.trim()).length >= 2);
  const shinyOk = gridRounds.filter((r) => draftReady(gridKind, r));
  const readyCount = isShiny ? shinyOk.length : ready.length;
  const shinyShownIndex = Math.max(0, gridRounds.findIndex((r) => r.id === active));
  const shinyShown = gridRounds[shinyShownIndex] ?? gridRounds[0];
  // Switching quiz type swaps the title too, unless you've typed your own.
  const TITLES: Record<QuizKind, string> = { ...QUIZ_TITLES, guess: DEFAULT_QUIZ.title };
  // The four-picture quizzes open straight on the grid (no intro) — tick "Start with an intro" to add one back.
  const setKind = (kind: QuizKind) => set({ kind, title: Object.values(TITLES).includes(opts.title) ? TITLES[kind] : opts.title, intro: !isGridKind(kind) });

  const make = async () => {
    if (!readyCount) {
      const need: Record<QuizKind, string> = {
        guess: 'Each round needs a picture and at least two answers.',
        shiny: 'Each round needs the normal picture and the real shiny.',
        odd: 'Each round needs four pictures: the odd one out and three that match.',
        fake: 'Each round needs four pictures: three real shinies and the fake.',
        detail: 'Each round needs the real picture (the three with mistakes are made from it).',
        cry: 'Each round needs four pictures and the answer’s cry — type four Pokédex numbers and tap Fetch.',
        zoomout: 'Each round needs a picture.',
        hilo: 'Each round needs two pictures and a stat where they aren’t tied — type two Pokédex numbers and tap Fetch.',
        dex: 'Each round needs four pictures and a Pokédex entry — type four Pokédex numbers and tap Fetch.',
        fusion: 'Each round needs a fusion picture — type the Head # and Body # (1–251) and tap Fetch, or add your own.',
      };
      toast(need[opts.kind]);
      return;
    }
    if (opts.music === 'custom' && !customMusic) { toast('Choose a music file first — or pick one of the built-in tunes.', 'error'); return; }
    stopMusic(); setHearing(false);
    setBusy(true);
    try {
      // One at a time so each round keeps its own picture even if one file fails.
      const picIds: (string | undefined)[] = [];
      if (!isShiny) for (const r of ready) picIds.push((await importFiles([r.file!]))[0]);
      // Four-picture quizzes: four pictures a round, imported in the order they're shown (A–D).
      const shinyIds: (string | undefined)[][] = [];
      // (Guess the fusion keeps its own order: the fused picture, then the head, then the body.)
      if (isShiny) for (const r of shinyOk) { const ids: (string | undefined)[] = []; for (const src of gridKind === 'fusion' ? fusionSources(r) : r.order) ids.push((await importFiles([r.files[src]!]))[0]); shinyIds.push(ids); }
      // Guess the cry: each winner's cry becomes a local sound, mixed into the video's audio like any other clip.
      const cryIds: (string | undefined)[] = [];
      if (gridKind === 'cry') for (const r of shinyOk) cryIds.push((await importFiles([r.audio!]))[0]);
      const sfxIds: (string | undefined)[] = [];
      const introId = opts.intro && opts.introSound !== 'none' ? opts.introSound : null;
      if (opts.sounds) for (const id of ['tick', 'tock', opts.kind === 'shiny' ? 'sparkle' : 'ding', 'whoosh', ...(introId ? [introId] : [])]) sfxIds.push((await importFiles([sfxFile(SFX.find((x) => x.id === id)!)]))[0]);
      const voiceId = opts.intro && voice ? (await importFiles([voice]))[0] : undefined;
      // Background music: a built-in loop (made on the spot, offline) or the file you chose.
      let musicId: string | undefined;
      const musicSource = opts.music === 'custom' ? customMusic : opts.music && opts.music !== 'none' ? builtInMusic(opts.music) : null;
      if (musicSource) musicId = (await importFiles([musicSource]))[0];
      if (musicSource && !musicId) toast('That music file couldn’t be opened, so the video has no background music.', 'error');
      const media = useApp.getState().project!.media;
      const byId = (id?: string) => media.find((m) => m.id === id) as MediaItem | undefined;
      let missedCry = 0;
      const qr: QuizRound[] = isShiny ? shinyOk.map((r, i) => {
        const variants = shinyIds[i].map((id) => byId(id)).filter(Boolean) as MediaItem[];
        const round: QuizRound = { picture: variants[0], answers: [], correct: gridCorrect(gridKind, r), variants, note: r.note.trim() || undefined, marks: gridKind === 'detail' ? gridMarks(r) : undefined };
        if (gridKind === 'cry') { round.audio = byId(cryIds[i]); if (!round.audio) missedCry++; }
        if (gridKind === 'dex') round.quote = r.quote.trim();
        if (gridKind === 'zoomout') { round.focus = r.focus; round.variants = undefined; }
        if (gridKind === 'fusion') { round.correct = 0; round.variants = variants.length === 3 ? variants.slice(1) : undefined; }
        if (gridKind === 'hilo') { round.question = HILO_QUESTIONS[r.stat]; round.values = r.order.map((src) => formatStat(r.stat, r.info[src]![r.stat])); }
        return round;
      }).filter((r) => (gridKind === 'zoomout' || gridKind === 'fusion' ? !!r.picture : r.variants!.length === KINDS[gridKind].sources.length)) : ready.map((r, i) => {
        const answers = r.answers.map((a) => a.trim()).filter(Boolean);
        const correctText = r.answers[r.correct]?.trim();
        return { picture: byId(picIds[i])!, answers, correct: Math.max(0, answers.indexOf(correctText ?? '')), focus: r.focus, zoom: r.zoom };
      }).filter((r) => r.picture);
      const o: QuizOptions = { ...opts, sounds: { tick: byId(sfxIds[0]), tock: byId(sfxIds[1]), ding: opts.kind === 'shiny' ? undefined : byId(sfxIds[2]), sparkle: opts.kind === 'shiny' ? byId(sfxIds[2]) : undefined, whoosh: byId(sfxIds[3]), boom: introId === 'boom' ? byId(sfxIds[4]) : undefined, sting: introId === 'sting' ? byId(sfxIds[4]) : undefined, introVoice: byId(voiceId), music: byId(musicId) } };
      if (missedCry) toast(`${missedCry} cry sound${missedCry === 1 ? '' : 's'} couldn’t be opened by this browser, so ${missedCry === 1 ? 'that round has' : 'those rounds have'} no cry.`, 'error');
      let start = 0;
      apply(`Quiz: ${qr.length} round${qr.length === 1 ? '' : 's'}`, (p) => { const r = buildQuiz(p, qr, o); start = r.start; return r.project; });
      // Remember which Pokémon went in, so "skip ones I've used" leaves them out next time.
      if (isShiny) rememberUsed(gridKind, shinyOk.flatMap((r) => r.fetched));
      else rememberUsed('guess', ready.map((r) => r.dex).filter((n): n is number => !!n));
      useTime.getState().setTime(start);
      useApp.getState().player?.seek(start);
      toast(`Made ${qr.length} quiz round${qr.length === 1 ? '' : 's'}${opts.intro ? ' with an intro' : ''} (${formatShort(quizLength(opts, qr.length))}). Every part is editable on the timeline.`, 'success');
      useApp.getState().setMobileSheet(null); // phones: show the finished quiz, not the Templates sheet
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally { setBusy(false); }
  };

  const [thumbBusy, setThumbBusy] = useState(false);
  /** Save a 1920×1080 PNG of the round being previewed, with every card neutral (no answer shown). */
  const thumbnail = async () => {
    if (!settings) return;
    setThumbBusy(true);
    try {
      const rounds = shinyOk.length || gridRounds.length;
      const file = await saveThumbnail(shinyShown.order.map((src) => shinyShown.urls[src]), look, rounds, settings, useApp.getState().project?.name ?? 'quiz');
      if (file) toast(`Saved ${file}`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally { setThumbBusy(false); }
  };

  return (
    <Dialog title="Quiz maker" onClose={onClose} width={1000} footer={<>
      <span className="faint" style={{ marginRight: 'auto', fontSize: 12, alignSelf: 'center' }}>{readyCount} round{readyCount === 1 ? '' : 's'} ready · {formatShort(quizLength(opts, readyCount))}</span>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || !readyCount} onClick={() => void make()}><Icon name="plus" size={15} />{busy ? 'Making…' : `Add ${readyCount || ''} round${readyCount === 1 ? '' : 's'} to the video`}</button>
    </>}>
      <div className="quiz-grid">
        <div className="quiz-preview-col">
          {settings && <QuizPreview settings={settings} opts={look} round={gridKind === 'zoomout' && isShiny ? { url: shinyShown.urls[0], answers: [], correct: 0, focus: shinyShown.focus, note: shinyShown.note.trim() || undefined } : shown} roundNumber={opts.firstRound + (isShiny ? shinyShownIndex : shownIndex)}
            shiny={isShiny && gridKind !== 'zoomout' ? {
              urls: (gridKind === 'fusion' ? fusionSources(shinyShown) : shinyShown.order).map((src) => shinyShown.urls[src]), correct: gridKind === 'fusion' ? 0 : gridCorrect(gridKind, shinyShown), note: shinyShown.note, marks: gridKind === 'detail' ? gridMarks(shinyShown) : undefined,
              quote: gridKind === 'dex' ? shinyShown.quote.trim() || 'The Pokédex entry shows here, with the name hidden as _____.' : undefined,
              question: gridKind === 'hilo' ? HILO_QUESTIONS[shinyShown.stat] : undefined,
              values: gridKind === 'hilo' && shinyShown.info[0] && shinyShown.info[1] ? shinyShown.order.map((src) => formatStat(shinyShown.stat, shinyShown.info[src]![shinyShown.stat])) : undefined,
            } : undefined} />}
          {settings && isGridKind(opts.kind) && (
            <button className="btn sm" style={{ marginTop: 8, width: '100%' }} disabled={thumbBusy} onClick={() => void thumbnail()}
              title="A 1920×1080 picture for YouTube: this round’s four Pokémon on the right, the title on the left">
              <Icon name="download" size={13} />{thumbBusy ? 'Making…' : 'Save 16:9 Thumbnail'}
            </button>
          )}
        </div>
        <div className="quiz-opts">
          <div className="field"><span>Quiz type</span>
            <Seg label="Quiz type" className="quiz-kinds" value={opts.kind} onChange={(v: QuizKind) => setKind(v)} options={[
              { value: 'guess', label: 'Who’s that?' }, { value: 'shiny', label: 'Spot the real shiny' }, { value: 'fake', label: 'Spot the fake shiny' },
              { value: 'odd', label: 'Odd one out' }, { value: 'detail', label: 'Detail detective' },
              { value: 'cry', label: 'Guess the cry' }, { value: 'zoomout', label: 'Zoom out / pixels' },
              { value: 'hilo', label: 'Higher or lower' }, { value: 'dex', label: 'Pokédex entry' },
              { value: 'fusion', label: 'Guess the fusion' },
            ]} />
          </div>
          <label className="field"><span>Title (shown every round)</span>
            <textarea className="input" rows={2} value={opts.title} onChange={(e) => set({ title: e.target.value })} aria-label="Quiz title" />
          </label>
          <div className="row">
            <label className="row grow"><input type="checkbox" checked={opts.showRound} onChange={() => set({ showRound: !opts.showRound })} /> Show “Round N”</label>
            {opts.showRound && <label className="row" style={{ gap: 6 }}>from <input className="input sm" type="text" inputMode="numeric" pattern="[0-9]*" value={roundText ?? String(opts.firstRound)} onFocus={(e) => e.target.select()}
              onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 4); setRoundText(t); if (+t >= 1) set({ firstRound: +t }); }}
              onBlur={() => setRoundText(null)} style={{ width: 64 }} aria-label="First round number" /></label>}
          </div>
          <label className="row"><input type="checkbox" checked={opts.intro} onChange={() => set({ intro: !opts.intro })} aria-label="Start with an intro" /> Start with an intro (title slams in)</label>
          {opts.intro && (
            <div className="quiz-intro">
              <PropRow label="Intro length" value={opts.introSeconds} min={0.5} max={6} step={0.5} unit="s" onChange={(v) => set({ introSeconds: Math.max(0.5, v) })} />
              <div className="field"><span>Under the title</span>
                <Seg label="Under the title" value={opts.introSub} onChange={(v: QuizOptions['introSub']) => set({ introSub: v })} options={[{ value: 'round', label: 'Round number' }, { value: 'custom', label: 'My own text' }, { value: 'none', label: 'Nothing' }]} />
              </div>
              {opts.introSub === 'custom' && <input className="input" value={opts.introText} onChange={(e) => set({ introText: e.target.value })} placeholder="e.g. Gen 1 edition" maxLength={40} aria-label="Text under the intro title" />}
              {opts.introSub === 'round' && <small className="faint">Shows “Round {opts.firstRound}” — change the number in “from” above.</small>}
              {opts.sounds && (
                <div className="field"><span>Intro sound</span>
                  <div className="row" style={{ gap: 6 }}>
                    <Seg label="Intro sound" value={opts.introSound} onChange={(v: QuizOptions['introSound']) => set({ introSound: v })} options={[{ value: 'sting', label: 'Sting' }, { value: 'boom', label: 'Boom' }, { value: 'none', label: 'None' }]} />
                    {opts.introSound !== 'none' && <button className="icon-btn sm" onClick={() => playSfx(opts.introSound)} aria-label="Hear the intro sound"><Icon name="play" size={13} /></button>}
                  </div>
                </div>
              )}
              <small className="muted" style={{ marginTop: 2 }}>Your voice (optional)</small>
              <div className="row wrap" style={{ gap: 6 }}>
                <VoiceRecorder onDone={(f) => { setVoice(f); toast('Got it — tap ▶ to hear it back.', 'success'); }} onError={(m) => toast(m, 'error')} />
                <button className="btn sm" onClick={() => voiceRef.current?.click()}><Icon name="upload" size={13} />{voice ? 'Use a file instead' : 'Add a sound file'}</button>
              </div>
              {voice && <div className="row" style={{ gap: 6 }}>
                <button className="icon-btn sm" onClick={() => playFile(voice)} aria-label="Hear your intro voice"><Icon name="play" size={13} /></button>
                <small className="grow faint" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{voice.name}</small>
                <button className="icon-btn sm" onClick={() => setVoice(null)} aria-label="Remove intro sound"><Icon name="trash" size={13} /></button>
              </div>}
              <small className="faint">Tap Record and shout the title (“Who’s that…?!”) — silence at the start and end is trimmed for you. It plays as the title lands. Your recording stays on this device.</small>
            </div>
          )}
          <PropRow label="Thinking time" value={opts.thinkSeconds} min={2} max={15} step={1} unit="s" onChange={(v) => set({ thinkSeconds: v })} />
          <PropRow label="Reveal time" value={opts.revealSeconds} min={1} max={8} step={0.5} unit="s" onChange={(v) => set({ revealSeconds: v })} />
          {!isShiny && <>
          <label className="field"><span>Hide the picture with</span>
            <Seg label="Hide the picture with" value={opts.hide} onChange={(v: HideMode) => set({ hide: v })} options={[{ value: 'zoom', label: 'Zoom' }, { value: 'silhouette', label: 'Silhouette' }, { value: 'blur', label: 'Blur' }, { value: 'pixelate', label: 'Pixels' }, { value: 'none', label: 'Nothing' }]} />
          </label>
          {opts.hide === 'zoom' && <>
            <PropRow label="Starting zoom" value={opts.zoom} min={1.5} max={8} step={0.5} unit="×" onChange={(v) => { set({ zoom: v }); refocus(v); }} />
            <small className="faint">The question shows a close-up, then zooms out to reveal. Tap <b>Close-up</b> on each picture to choose exactly which part to show and how close.</small>
          </>}
          {opts.hide === 'silhouette' && <small className="faint">Silhouettes need pictures with a see-through background (PNG). For photos, pick Blur or Pixels.</small>}
          </>}
          <label className="field"><span>Background</span>
            <Seg label="Background" value={opts.background} onChange={(v: QuizOptions['background']) => set({ background: v })} options={[{ value: 'streaks', label: 'Streaks' }, { value: 'speedlines', label: 'Speed lines' }, { value: 'rays', label: 'Sunburst' }, { value: 'dots', label: 'Dots' }, { value: 'gradient', label: 'Gradient' }]} />
          </label>
          {!isShiny && <label className="row"><input type="checkbox" checked={opts.burst} onChange={() => set({ burst: !opts.burst })} /> Starburst behind the picture</label>}
          <div className="row" style={{ gap: 14 }}>
            <label className="row" style={{ fontSize: 13 }}><input type="color" className="swatch" value={opts.bgColour} onChange={(e) => set({ bgColour: e.target.value })} aria-label="Background colour" />Background</label>
            <label className="row" style={{ fontSize: 13 }}><input type="color" className="swatch" value={opts.accent} onChange={(e) => set({ accent: e.target.value })} aria-label="Title colour" />Title & letters</label>
          </div>
          {!isShiny && <>
          <label className="field"><span>Answers</span>
            <Seg label="Answer layout" value={opts.answerLayout} onChange={(v: QuizOptions['answerLayout']) => set({ answerLayout: v })} options={[{ value: 'grid', label: '2 × 2 grid' }, { value: 'list', label: 'One per row' }]} />
          </label>
          <PropRow label="Answer size" value={Math.round(opts.answerSize * 100)} min={70} max={160} step={5} unit="%" onChange={(v) => set({ answerSize: v / 100 })} />
          </>}
          <label className="field"><span>Countdown</span>
            <Seg label="Countdown" value={opts.countdown} onChange={(v: QuizOptions['countdown']) => set({ countdown: v })} options={[{ value: 'bar', label: 'Bar' }, { value: 'ring', label: 'Ring' }, { value: 'none', label: 'None' }]} />
          </label>
          {opts.kind === 'zoomout' && (
            <div className="field"><span>Reveal style</span>
              <Seg label="Reveal style" value={opts.zoomStyle ?? 'zoom'} onChange={(v: 'zoom' | 'pixel') => set({ zoomStyle: v })} options={[{ value: 'zoom', label: 'Zoom out' }, { value: 'pixel', label: 'Pixelate' }]} />
            </div>
          )}
          <div className="quiz-growth">
            <label className="row"><input type="checkbox" checked={!!opts.endScreen} onChange={() => set({ endScreen: !opts.endScreen })} aria-label="Add 5s End Screen" /> Add 5s End Screen <small className="faint">(Recommended for 16:9 YouTube videos)</small></label>
            {opts.endScreen && <small className="faint">“WHAT WAS YOUR SCORE? COMMENT BELOW 👇” on the same background, with space left at the sides for YouTube’s end-screen video and subscribe buttons.</small>}
            <label className="field"><span>Channel watermark</span>
              <input className="input sm" value={opts.watermark ?? ''} maxLength={40} placeholder="@WhoDatMon (empty = none)" onChange={(e) => set({ watermark: e.target.value })} aria-label="Channel watermark" />
            </label>
            {readyCount >= MILESTONE_MIN_ROUNDS && <small className="faint">With {MILESTONE_MIN_ROUNDS}+ rounds, “HALFWAY!” and “FINAL ROUND!” badges appear beside the round counter.</small>}
            {readyCount >= RAMP_MIN_ROUNDS && (
              <label className="row"><input type="checkbox" checked={!!opts.ramp} onChange={() => set({ ramp: !opts.ramp })} aria-label="Difficulty Ramp" /> Difficulty Ramp <small className="faint">({opts.thinkSeconds + 1}s → {opts.thinkSeconds}s → {Math.max(2, opts.thinkSeconds - 1)}s thinking time, labelled EASY / MEDIUM / HARD)</small></label>
            )}
          </div>
          <label className="row"><input type="checkbox" checked={opts.sounds} onChange={() => set({ sounds: !opts.sounds })} /> Sound effects (whoosh, tick-tock, {opts.kind === 'shiny' ? 'sparkle' : 'chime'}{opts.intro ? ', boom' : ''})</label>
          <div className="quiz-music" role="group" aria-label="Background Music">
            <div className="label">Background Music</div>
            <Seg label="Music source" className="music-seg" value={opts.music ?? 'none'} onChange={(v: NonNullable<QuizOptions['music']>) => { stopMusic(); setHearing(false); set({ music: v }); }}
              options={[{ value: 'none', label: 'None' }, ...MUSIC.map((m) => ({ value: m.id, label: m.name })), { value: 'custom', label: 'Custom MP3/WAV' }]} />
            {opts.music && opts.music !== 'none' && opts.music !== 'custom' && <small className="faint">{MUSIC.find((m) => m.id === opts.music)?.description} Made by Framewright, so it’s 100% copyright-free and works offline.</small>}
            {opts.music === 'custom' && (
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={() => musicRef.current?.click()}><Icon name="upload" size={13} />{customMusic ? 'Choose a different file' : 'Choose a music file'}</button>
                <small className="grow faint" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{customMusic ? customMusic.name : 'MP3 or WAV — use music you’re allowed to use.'}</small>
                <input ref={musicRef} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" hidden aria-label="Music file" onChange={(e) => {
                  const f = e.target.files?.[0]; e.target.value = '';
                  if (f) { stopMusic(); setHearing(false); setCustomMusic(f); }
                }} />
              </div>
            )}
            {opts.music && opts.music !== 'none' && (
              <>
                <div className="row" style={{ gap: 6 }}>
                  <div className="grow"><PropRow label="Music volume" value={opts.musicVolume ?? 0.18} min={0} max={1} step={0.01} display={100} unit="%" onChange={(v) => set({ musicVolume: v })} /></div>
                  <button className="icon-btn sm" disabled={opts.music === 'custom' && !customMusic} aria-pressed={hearing} aria-label={hearing ? 'Stop the music' : 'Hear the music'}
                    onClick={() => {
                      if (hearing) { stopMusic(); setHearing(false); return; }
                      const f = opts.music === 'custom' ? customMusic : builtInMusic(opts.music as MusicId);
                      if (f) { playMusic(f, opts.musicVolume ?? 0.18); setHearing(true); }
                    }}><Icon name={hearing ? 'pause' : 'play'} size={13} /></button>
                </div>
                <small className="faint">Repeats for the whole video and fades out over the last 0.8 s. {opts.kind === 'cry' || voice ? 'Dips to 4% while a cry or your voice plays.' : ''}</small>
              </>
            )}
          </div>
        </div>
        {isShiny ? <ShinyRounds key={gridKind} kind={gridKind} rounds={gridRounds} setRounds={setGridRounds} firstRound={opts.firstRound} activeId={shinyShown.id} onActive={setActive} onError={(m) => toast(m, 'error')} onInfo={(m) => toast(m)} /> : (
        <div className="quiz-rounds">
          <GenFill kind="guess" busy={filling} onFill={(c) => void fillGuess(c)} />
          {rounds.map((r, i) => (
            <div key={r.id} className={`quiz-round${r.id === shown.id && rounds.length > 1 ? ' previewing' : ''}`} onFocus={() => setActive(r.id)}>
              {opts.hide === 'zoom' && r.url && r.size
                ? <ZoomThumb r={r} zoom={opts.zoom} index={i} onEdit={() => { setActive(r.id); setEditing(r.id); }} onChange={() => fileRefs.current.get(r.id)?.click()} />
                : <button className="quiz-pic" onClick={() => fileRefs.current.get(r.id)?.click()} aria-label={`Picture for round ${i + 1}`}>
                  {r.url ? <img src={r.url} alt="" /> : <><Icon name="image" size={22} /><small>{r.busy ? 'Loading…' : 'Picture'}</small></>}
                </button>}
              <input ref={(el) => { if (el) fileRefs.current.set(r.id, el); }} type="file" accept="image/*" hidden onChange={(e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (f) setPicture(r.id, f, { dex: undefined }); // your own picture: not a Pokédex one
              }} />
              <div className="quiz-answers">
                <div className="row"><b className="grow">Round {opts.firstRound + i}</b>
                  {rounds.length > 1 && <button className="icon-btn sm" onClick={() => setRounds(rounds.filter((x) => x.id !== r.id))} aria-label={`Remove round ${i + 1}`}><Icon name="trash" size={13} /></button>}
                </div>
                {r.answers.map((a, j) => (
                  <label key={j} className="row quiz-answer">
                    <input type="radio" name={`correct-${r.id}`} checked={r.correct === j} onChange={() => upd(r.id, { correct: j })} aria-label={`Answer ${'ABCD'[j]} is correct`} title="Right answer" />
                    <span className="mono">{'ABCD'[j]})</span>
                    <input className="input sm grow" value={a} placeholder={j < 2 ? 'Answer' : 'Answer (optional)'} onChange={(e) => upd(r.id, { answers: r.answers.map((x, k) => (k === j ? e.target.value : x)) })} aria-label={`Round ${i + 1} answer ${'ABCD'[j]}`} />
                  </label>
                ))}
                <small className="faint">Tick the right answer.</small>
              </div>
            </div>
          ))}
          <button className="btn" onClick={() => setRounds([...rounds, blank()])}><Icon name="plus" size={14} />Add a round</button>
        </div>
        )}
      </div>
      {editing !== null && (() => {
        const i = rounds.findIndex((x) => x.id === editing);
        const r = rounds[i];
        if (!r?.url || !r.size) return null;
        return (
          <ZoomEditor url={r.url} size={r.size} round={opts.firstRound + i}
            value={{ focus: r.focus ?? { x: 0.5, y: 0.5 }, zoom: r.zoom ?? opts.zoom }}
            onSave={(c) => upd(r.id, { focus: c.focus, zoom: c.zoom, autoFocus: false })}
            onClose={() => setEditing(null)}
            suggest={(zoom) => new Promise((res) => { const img = new Image(); img.onload = () => res(suggestFocus(img, zoom)); img.src = r.url!; })} />
        );
      })()}
    </Dialog>
  );
}
