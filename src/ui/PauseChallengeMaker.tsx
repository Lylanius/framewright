/** Pause Challenge maker dialog: proper TCG cards or your own pictures → a pause-on-the-target video. */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildPauseChallenge, circleXAtFrame, DEFAULT_PAUSE, pauseLayout, planPause, seededSample,
  type PauseItem, type PauseMode, type PauseOptions,
} from '../core/pauseChallenge';
import { SFX, sfxFile } from '../core/sfx';
import { formatShort } from '../core/time';
import type { MediaItem } from '../core/types';
import { Dialog, PropRow, Seg } from './components/Controls';
import { Icon } from './components/Icon';
import { useApp, useTime } from './store';
import { fetchTcgCardFile, fetchTcgCards, fetchTcgSets, tcgCardImageUrl, tcgCardLabel, type TcgCard, type TcgSet } from './tcgdex';

interface OwnItem { id: number; file: File; url: string; label: string }
interface PreviewItem { key: string; label: string; url: string }

let ownSeq = 1;
// Session caches: reopening the maker shouldn't re-download the set list.
let setsCache: Promise<TcgSet[]> | null = null;
const cardsCache = new Map<string, Promise<TcgCard[]>>();

const prettyLabel = (name: string) =>
  name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Picture';

export function PauseChallengeMaker({ onClose }: { onClose: () => void }) {
  const { importFiles, apply, toast } = useApp();
  const settings = useApp((s) => s.project?.settings) ?? { width: 1080, height: 1920, fps: 30, background: '#000', sampleRate: 48000 };
  const [opts, setOpts] = useState({ ...DEFAULT_PAUSE });
  const [soundsOn, setSoundsOn] = useState(true);
  const [source, setSource] = useState<'tcg' | 'own'>('tcg');
  const [busy, setBusy] = useState('');
  const set = (patch: Partial<typeof opts>) => setOpts((o) => ({ ...o, ...patch }));

  /* ---- proper TCG cards (TCGdex) ---- */
  const [sets, setSets] = useState<TcgSet[]>([]);
  const [setId, setSetId] = useState('base3');
  const [setSearch, setSetSearch] = useState('');
  const [cards, setCards] = useState<TcgCard[]>([]);
  const [cardSearch, setCardSearch] = useState('');
  const [targetCardId, setTargetCardId] = useState('');
  const [poolMode, setPoolMode] = useState<'set' | 'selected'>('set');
  const [poolSize, setPoolSize] = useState(30);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tcgError, setTcgError] = useState('');
  const [tcgLoading, setTcgLoading] = useState(true);
  const [tcgReload, setTcgReload] = useState(0);

  const loadSets = () => {
    setTcgLoading(true);
    setTcgError('');
    setsCache ??= fetchTcgSets();
    setsCache.then((list) => { setSets(list); }).catch((e: Error) => { setsCache = null; setTcgError(e.message); }).finally(() => setTcgLoading(false));
  };
  useEffect(loadSets, []);

  useEffect(() => {
    let live = true;
    setTcgLoading(true);
    setTcgError('');
    let p = cardsCache.get(setId);
    if (!p) { p = fetchTcgCards(setId); cardsCache.set(setId, p); }
    p.then((list) => {
      if (!live) return;
      setCards(list);
      setSelectedIds([]);
      setCardSearch('');
      setTargetCardId((cur) => {
        if (list.some((c) => c.id === cur)) return cur;
        const gengar = list.find((c) => c.name === 'Gengar');
        const pick = gengar ?? list[0];
        if (pick) updateHookForTarget(pick.name);
        return pick?.id ?? '';
      });
    }).catch((e: Error) => {
      cardsCache.delete(setId);
      if (live) { setCards([]); setTcgError(e.message); }
    }).finally(() => { if (live) setTcgLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setId, tcgReload]);

  const currentSet = sets.find((s) => s.id === setId);
  const targetCard = cards.find((c) => c.id === targetCardId);
  const tcgPool = useMemo<TcgCard[]>(() => {
    if (!targetCard) return [];
    if (poolMode === 'selected') return cards.filter((c) => c.id === targetCard.id || selectedIds.includes(c.id));
    return seededSample(cards, targetCard, Math.min(poolSize, cards.length), `${setId}:${targetCard.id}:${poolSize}`);
  }, [cards, targetCard, poolMode, selectedIds, poolSize, setId]);

  /* ---- your own pictures (anime, anything) ---- */
  const [own, setOwn] = useState<OwnItem[]>([]);
  const [ownTargetId, setOwnTargetId] = useState<number | null>(null);
  const ownRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => own.forEach((o) => URL.revokeObjectURL(o.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const addOwn = (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) { toast('Choose picture files (PNG, JPG, WebP…).', 'error'); return; }
    const fresh = images.map((file) => ({ id: ownSeq++, file, url: URL.createObjectURL(file), label: prettyLabel(file.name) }));
    setOwn((cur) => [...cur, ...fresh]);
    if (ownTargetId === null && fresh[0]) { setOwnTargetId(fresh[0].id); updateHookForTarget(fresh[0].label); }
  };

  /* ---- optional background picture/video ---- */
  const [bgFile, setBgFile] = useState<File | null>(null);
  const [bgUrl, setBgUrl] = useState('');
  const bgRef = useRef<HTMLInputElement>(null);
  const chooseBg = (f: File | null) => {
    if (bgUrl) URL.revokeObjectURL(bgUrl);
    setBgFile(f);
    setBgUrl(f ? URL.createObjectURL(f) : '');
  };
  useEffect(() => () => { if (bgUrl) URL.revokeObjectURL(bgUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Keep the default hook naming the target, until the words are edited by hand. */
  function updateHookForTarget(label: string) {
    setOpts((o) => (/^PAUSE ON\n.+\!$/i.test(o.hook.trim()) ? { ...o, hook: `PAUSE ON\n${label.toUpperCase()}!` } : o));
  }

  /* ---- preview plan ---- */
  const previewItems: PreviewItem[] = source === 'tcg'
    ? tcgPool.map((c) => ({ key: c.id, label: tcgCardLabel(c, currentSet?.cardCount), url: tcgCardImageUrl(c, 'low') }))
    : own.map((o) => ({ key: String(o.id), label: o.label, url: o.url }));
  const targetIndex = source === 'tcg'
    ? tcgPool.findIndex((c) => c.id === targetCardId)
    : own.findIndex((o) => o.id === ownTargetId);
  const targetLabel = targetIndex >= 0 ? previewItems[targetIndex]?.label ?? '' : '';
  const plan = useMemo(
    () => (previewItems.length >= 2 && targetIndex >= 0 ? planPause(settings.fps, previewItems.length, targetIndex, opts) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.fps, previewItems.length, targetIndex, opts.mode, opts.durationSeconds, opts.framesPerCard, opts.targetAppearances, opts.seed],
  );
  const layout = pauseLayout(settings.width, settings.height, opts.mode, opts.imageSize);

  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => { if (plan && frame >= plan.totalFrames) setFrame(0); }, [plan, frame]);
  useEffect(() => {
    if (!playing || !plan) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const step = (now: number) => {
      acc += ((now - last) / 1000) * plan.fps;
      last = now;
      if (acc >= 1) {
        const whole = Math.floor(acc);
        acc -= whole;
        setFrame((f) => (f + whole) % plan.totalFrames);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, plan]);

  const jumpToTarget = (slot: number) => {
    if (!plan) return;
    setPlaying(false);
    setFrame(plan.slotFrames[slot]);
  };

  /* ---- make it ---- */
  const make = async () => {
    if (!plan || targetIndex < 0) { toast('Pick a target and at least one other picture first.'); return; }
    setBusy('Preparing…');
    try {
      let items: PauseItem[] = [];
      let finalTarget = targetIndex;
      if (source === 'tcg') {
        if (!targetCard || !currentSet) throw new Error('The card set is still loading — try again in a moment.');
        // Download the full card fronts in small batches, keeping pool order.
        const files: (File | null)[] = new Array(tcgPool.length).fill(null);
        let done = 0;
        for (let i = 0; i < tcgPool.length; i += 6) {
          const batch = tcgPool.slice(i, i + 6);
          const results = await Promise.allSettled(batch.map((c) => fetchTcgCardFile(c, currentSet.name)));
          results.forEach((r, j) => { if (r.status === 'fulfilled') files[i + j] = r.value; });
          done += batch.length;
          setBusy(`Downloading card fronts… ${done}/${tcgPool.length}`);
        }
        const targetAt = tcgPool.findIndex((c) => c.id === targetCard.id);
        if (!files[targetAt]) throw new Error(`Couldn’t download the target card (${targetCard.name}). Check you’re online and try again.`);
        const kept = tcgPool.map((card, i) => ({ card, file: files[i] })).filter((x): x is { card: TcgCard; file: File } => !!x.file);
        if (kept.length < 2) throw new Error('Only the target card downloaded — the others failed. Try again, or use your own pictures.');
        if (kept.length < tcgPool.length) toast(`${tcgPool.length - kept.length} card front${tcgPool.length - kept.length === 1 ? '' : 's'} couldn’t be downloaded, so the pool is a little smaller.`, 'error');
        setBusy('Importing cards into the project…');
        const ids = await importFiles(kept.map((x) => x.file));
        const media = useApp.getState().project!.media;
        items = kept.flatMap((x, i) => {
          const m = media.find((mm) => mm.id === ids[i]);
          return m ? [{ media: m, label: tcgCardLabel(x.card, currentSet.cardCount) }] : [];
        });
        finalTarget = kept.findIndex((x) => x.card.id === targetCard.id);
      } else {
        setBusy('Importing your pictures…');
        const ids = await importFiles(own.map((o) => o.file));
        const media = useApp.getState().project!.media;
        items = own.flatMap((o, i) => {
          const m = media.find((mm) => mm.id === ids[i]);
          return m ? [{ media: m, label: o.label }] : [];
        });
        finalTarget = own.findIndex((o) => o.id === ownTargetId);
      }
      if (items.length < 2 || finalTarget < 0 || finalTarget >= items.length) throw new Error('Those pictures couldn’t be imported. Try different files.');

      let tick: MediaItem | undefined;
      let pop: MediaItem | undefined;
      if (soundsOn) {
        const ids = await importFiles(['tick', 'pop'].map((id) => sfxFile(SFX.find((x) => x.id === id)!)));
        const media = useApp.getState().project!.media;
        tick = media.find((m) => m.id === ids[0]);
        pop = media.find((m) => m.id === ids[1]);
      }
      let backgroundMedia: MediaItem | undefined;
      if (bgFile) {
        const [id] = await importFiles([bgFile]);
        backgroundMedia = useApp.getState().project!.media.find((m) => m.id === id);
        if (!backgroundMedia) toast('That background couldn’t be opened, so the animated background is used instead.', 'error');
      }

      const options: PauseOptions = { ...opts, sounds: { tick, pop }, backgroundMedia };
      let start = 0;
      let made: ReturnType<typeof planPause> | null = null;
      apply(`Pause challenge: ${items[finalTarget].label}`, (p) => {
        const r = buildPauseChallenge(p, items, finalTarget, options);
        start = r.start;
        made = r.plan;
        return r.project;
      });
      useTime.getState().setTime(start);
      useApp.getState().player?.seek(start);
      const count = made ? (made as ReturnType<typeof planPause>).targetSlots.length : opts.targetAppearances;
      toast(`Made your pause challenge (${formatShort(plan.duration)}): pause on ${items[finalTarget].label}, lined up ${count} time${count === 1 ? '' : 's'}. Every part is editable on the timeline.`, 'success');
      useApp.getState().setMobileSheet(null);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const shownSets = sets.filter((s) => s.name.toLowerCase().includes(setSearch.toLowerCase()) || s.id === setId);
  const shownCards = cards.filter((c) => `${c.name} ${c.localId}`.toLowerCase().includes(cardSearch.toLowerCase()));
  const hookLines = opts.hook.split('\n').map((l) => l.trim()).filter(Boolean);
  const boxW = (layout.box / settings.width) * 100;
  const boxH = (layout.box / settings.height) * 100;
  const centreTop = (0.5 + layout.centreY) * 100;

  return (
    <Dialog title="Pause Challenge maker" onClose={onClose} width={1120} footer={<>
      <span className="faint" style={{ marginRight: 'auto', fontSize: 12, alignSelf: 'center' }}>
        {plan ? `${previewItems.length} pictures · target lined up ${plan.targetSlots.length}× · ${formatShort(plan.duration)}` : 'Pick a target and at least one other picture'}
      </span>
      <button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!!busy || !plan} onClick={() => void make()}>
        <Icon name="target" size={15} />{busy || 'Add to the video'}
      </button>
    </>}>
      <div className="pause-grid">
        <div className="pause-preview-col">
          <div
            className="pause-preview"
            role="img"
            aria-label={plan ? `Preview: ${opts.mode === 'rapid' ? 'pictures cycling rapidly' : 'pictures travelling through a red circle'}, pause on ${targetLabel}` : 'Pause challenge preview'}
            style={{ background: `radial-gradient(120% 90% at 50% 0%, ${opts.accent}33, transparent 55%), linear-gradient(160deg, ${opts.bgColour}, #0b0620)` }}
          >
            {bgUrl && (bgFile?.type.startsWith('video/')
              ? <video className="pause-bg-media" src={bgUrl} muted loop autoPlay playsInline />
              : <img className="pause-bg-media" src={bgUrl} alt="" />)}
            <div className="pause-hook" aria-hidden="true">
              {hookLines.map((line, i) => <span key={i} style={i > 0 ? { color: opts.accent } : undefined}>{line}</span>)}
            </div>
            {!plan && <div className="pause-preview-empty">{tcgLoading && source === 'tcg' ? 'Loading proper card fronts…' : 'Your preview appears here once a target and pool are chosen.'}</div>}
            {plan && opts.mode === 'rapid' && (() => {
              const slot = Math.min(plan.sequence.length - 1, Math.floor(frame / plan.stepFrames));
              const item = previewItems[plan.sequence[slot]];
              const isTarget = plan.sequence[slot] === targetIndex;
              return item ? (
                <img
                  key={slot}
                  className={`pause-picture${isTarget ? ' target' : ''}`}
                  src={item.url}
                  alt=""
                  style={{ width: `${boxW}%`, height: `${boxH}%`, top: `${centreTop}%`, ...(isTarget ? { filter: `drop-shadow(0 0 14px ${opts.accent})` } : {}) }}
                />
              ) : null;
            })()}
            {plan && opts.mode === 'circle' && plan.sequence.map((itemIndex, pass) => {
              const x = circleXAtFrame(plan.slotFrames[pass], frame, layout.spacing, plan.stepFrames, settings.width);
              if (Math.abs(x) > 0.78) return null;
              const item = previewItems[itemIndex];
              if (!item) return null;
              const centred = frame === plan.slotFrames[pass];
              return (
                <img
                  key={pass}
                  className={`pause-picture conveyor${centred && itemIndex === targetIndex ? ' target' : ''}`}
                  src={item.url}
                  alt=""
                  style={{ width: `${boxW}%`, height: `${boxH}%`, top: `${centreTop}%`, left: `${50 + x * 100}%` }}
                />
              );
            })}
            {opts.mode === 'circle' && (
              <div
                className="pause-red-circle"
                aria-hidden="true"
                style={{ width: `${(layout.circleDiameter / settings.width) * 100}%`, top: `${centreTop}%` }}
              />
            )}
            {opts.cta.trim() && <div className="pause-cta" aria-hidden="true">{opts.cta}</div>}
            {opts.watermark.trim() && <div className="pause-watermark" aria-hidden="true">{opts.watermark}</div>}
          </div>

          {plan && (
            <div className="pause-preview-controls">
              <div className="row" style={{ gap: 6 }}>
                <button className="icon-btn sm" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause preview' : 'Play preview'}>
                  <Icon name={playing ? 'pause' : 'play'} size={14} />
                </button>
                <button className="icon-btn sm" onClick={() => { setPlaying(false); setFrame((f) => (f - 1 + plan.totalFrames) % plan.totalFrames); }} aria-label="Previous frame">
                  <Icon name="stepBack" size={14} />
                </button>
                <button className="icon-btn sm" onClick={() => { setPlaying(false); setFrame((f) => (f + 1) % plan.totalFrames); }} aria-label="Next frame">
                  <Icon name="stepFwd" size={14} />
                </button>
                <span className="mono faint" style={{ fontSize: 12 }}>frame {frame + 1}/{plan.totalFrames} · {(frame / plan.fps).toFixed(2)}s</span>
              </div>
              <input
                type="range" min={0} max={plan.totalFrames - 1} step={1} value={frame}
                aria-label="Preview frame"
                onChange={(e) => { setPlaying(false); setFrame(+e.target.value); }}
              />
              <div className="row wrap" style={{ gap: 4 }}>
                <small className="faint">Jump to target:</small>
                {plan.targetSlots.map((slot, i) => (
                  <button key={slot} className="btn sm" onClick={() => jumpToTarget(slot)} aria-label={`Jump to target appearance ${i + 1} at ${plan.targetTimes[i].toFixed(2)} seconds`}>
                    {i + 1} · {plan.targetTimes[i].toFixed(1)}s
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="pause-opts">
          <div className="field"><span>Challenge style</span>
            <Seg label="Challenge style" value={opts.mode} onChange={(v: PauseMode) => set({ mode: v })} options={[
              { value: 'rapid', label: 'Rapid cycle — pause on it' },
              { value: 'circle', label: 'Red circle — stop it in the ring' },
            ]} />
          </div>
          <small className="faint">
            {opts.mode === 'rapid'
              ? 'One picture at a time, changing every few frames. Viewers pause and screenshot what they land on.'
              : 'Pictures travel sideways through the red circle. The target is exactly in the middle of the ring for a moment — viewers pause right then.'}
          </small>

          <div className="field"><span>Pictures</span>
            <Seg label="Picture source" value={source} onChange={setSource} options={[
              { value: 'tcg', label: 'Proper Pokémon cards' },
              { value: 'own', label: 'My own pictures' },
            ]} />
          </div>

          {source === 'tcg' ? (
            <div className="pause-source">
              {tcgError && (
                <div className="notice" role="alert">
                  <Icon name="warning" size={16} />
                  <div className="grow">{tcgError}</div>
                  <button className="btn sm" onClick={() => { cardsCache.delete(setId); loadSets(); setTcgReload((n) => n + 1); }}>Retry</button>
                </div>
              )}
              <div className="row wrap" style={{ gap: 6 }}>
                <label className="field grow"><span>Search sets</span>
                  <input className="input" value={setSearch} onChange={(e) => setSetSearch(e.target.value)} placeholder="e.g. Fossil" aria-label="Search card sets" />
                </label>
                <label className="field grow"><span>Set</span>
                  <select className="input" value={setId} onChange={(e) => setSetId(e.target.value)} aria-label="Card set">
                    {!sets.length && <option value="base3">Fossil</option>}
                    {shownSets.map((s) => <option key={s.id} value={s.id}>{s.name}{s.cardCount ? ` (${s.cardCount} cards)` : ''}</option>)}
                  </select>
                </label>
              </div>
              <div className="field"><span>Pool</span>
                <Seg label="Card pool" value={poolMode} onChange={setPoolMode} options={[
                  { value: 'set', label: 'From the whole set' },
                  { value: 'selected', label: 'Cards I tick' },
                ]} />
              </div>
              {poolMode === 'set'
                ? <PropRow label="Pool size" value={poolSize} min={6} max={80} step={1} onChange={(v) => setPoolSize(Math.round(v))} />
                : <small className="faint">Tick the cards to include. The target is always in the pool. {tcgPool.length} chosen.</small>}
              <label className="field"><span>Find a card</span>
                <input className="input" value={cardSearch} onChange={(e) => setCardSearch(e.target.value)} placeholder="Name or number, e.g. Gengar or 5" aria-label="Find a card" />
              </label>
              <small className="faint">
                Tap a card to make it the target{poolMode === 'selected' ? '; tick cards to build the pool' : ''}.
                {targetCard && <> Target: <b>{tcgCardLabel(targetCard, currentSet?.cardCount)}</b> — the picture itself shows any 1st Edition stamp; nothing is faked.</>}
              </small>
              <div className="pause-card-grid" role="group" aria-label="Cards in this set">
                {tcgLoading && !cards.length && <small className="faint">Loading cards…</small>}
                {shownCards.map((card) => {
                  const isTarget = card.id === targetCardId;
                  const inPool = poolMode === 'selected' && (isTarget || selectedIds.includes(card.id));
                  return (
                    <div key={card.id} className={`pause-card${isTarget ? ' target' : ''}${inPool ? ' in-pool' : ''}`}>
                      <button
                        className="pause-card-main"
                        aria-pressed={isTarget}
                        aria-label={`Make ${tcgCardLabel(card, currentSet?.cardCount)} the target`}
                        onClick={() => { setTargetCardId(card.id); updateHookForTarget(card.name); }}
                      >
                        <img src={tcgCardImageUrl(card, 'low')} alt="" loading="lazy" />
                        <span>{card.name}</span>
                        <small className="mono">{card.localId}{currentSet?.cardCount ? `/${currentSet.cardCount}` : ''}</small>
                        {isTarget && <span className="pause-badge">TARGET</span>}
                      </button>
                      {poolMode === 'selected' && (
                        <label className="pause-pool-tick">
                          <input
                            type="checkbox"
                            checked={inPool}
                            disabled={isTarget}
                            aria-label={`Include ${card.name} in the pool`}
                            onChange={(e) => setSelectedIds((cur) => (e.target.checked ? [...cur, card.id] : cur.filter((id) => id !== card.id)))}
                          /> Pool
                        </label>
                      )}
                    </div>
                  );
                })}
                {!tcgLoading && cards.length > 0 && !shownCards.length && <small className="faint">No cards match that search.</small>}
              </div>
              <small className="faint">Card fronts are fetched from TCGdex when you make the video and kept as ordinary pictures in the project. Only the set and cards you choose are requested.</small>
            </div>
          ) : (
            <div className="pause-source">
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn" onClick={() => ownRef.current?.click()}><Icon name="upload" size={15} />Add pictures</button>
                {own.length > 0 && <button className="btn ghost" onClick={() => { own.forEach((o) => URL.revokeObjectURL(o.url)); setOwn([]); setOwnTargetId(null); }}>Clear all</button>}
                <small className="faint">{own.length} picture{own.length === 1 ? '' : 's'} — anime stills, characters, anything. Tap one to make it the target.</small>
              </div>
              <input ref={ownRef} type="file" accept="image/*" multiple hidden aria-label="Add your own pictures"
                onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; addOwn(f); }} />
              <div className="pause-card-grid" role="group" aria-label="Your pictures">
                {own.map((o) => {
                  const isTarget = o.id === ownTargetId;
                  return (
                    <div key={o.id} className={`pause-card${isTarget ? ' target' : ''}`}>
                      <button className="pause-card-main" aria-pressed={isTarget} aria-label={`Make ${o.label} the target`}
                        onClick={() => { setOwnTargetId(o.id); updateHookForTarget(o.label); }}>
                        <img src={o.url} alt="" />
                        <span>{o.label}</span>
                        {isTarget && <span className="pause-badge">TARGET</span>}
                      </button>
                      <button className="icon-btn sm pause-card-remove" aria-label={`Remove ${o.label}`}
                        onClick={() => {
                          URL.revokeObjectURL(o.url);
                          setOwn((cur) => cur.filter((x) => x.id !== o.id));
                          if (isTarget) setOwnTargetId(own.find((x) => x.id !== o.id)?.id ?? null);
                        }}>
                        <Icon name="trash" size={13} />
                      </button>
                    </div>
                  );
                })}
                {!own.length && <small className="faint">No pictures yet. Add a target plus a few others to cycle through.</small>}
              </div>
            </div>
          )}

          <label className="field"><span>Hook (second line in the accent colour)</span>
            <textarea className="input" rows={2} value={opts.hook} onChange={(e) => set({ hook: e.target.value })} aria-label="Hook text" />
          </label>
          <label className="field"><span>Call to action</span>
            <input className="input" value={opts.cta} onChange={(e) => set({ cta: e.target.value })} aria-label="Call to action" />
          </label>
          <label className="field"><span>Watermark</span>
            <input className="input sm" value={opts.watermark} maxLength={40} placeholder="@WhoDatMon (empty = none)" onChange={(e) => set({ watermark: e.target.value })} aria-label="Watermark" />
          </label>

          <PropRow label="Length" value={opts.durationSeconds} min={3} max={12} step={0.5} unit="s" onChange={(v) => set({ durationSeconds: v })} />
          <div className="field"><span>{opts.mode === 'rapid' ? 'Frames per picture' : 'Conveyor speed'}</span>
            <Seg label={opts.mode === 'rapid' ? 'Frames per picture' : 'Conveyor speed'} value={String(opts.framesPerCard)}
              onChange={(v: string) => set({ framesPerCard: +v })}
              options={opts.mode === 'rapid'
                ? [{ value: '2', label: '2 · hardest' }, { value: '3', label: '3 · classic' }, { value: '4', label: '4 · easier' }]
                : [{ value: '2', label: 'Fast' }, { value: '3', label: 'Classic' }, { value: '4', label: 'Steady' }]} />
          </div>
          <PropRow label="Target appearances" value={opts.targetAppearances} min={1} max={10} step={1} onChange={(v) => set({ targetAppearances: Math.round(v) })} />
          <PropRow label="Picture size" value={Math.round(opts.imageSize * 100)} min={70} max={120} step={5} unit="%" onChange={(v) => set({ imageSize: v / 100 })} />
          <div className="row wrap" style={{ gap: 6, alignItems: 'flex-end' }}>
            <label className="field grow"><span>Shuffle seed</span>
              <input className="input" value={opts.seed} onChange={(e) => set({ seed: e.target.value })} aria-label="Shuffle seed" />
            </label>
            <button className="btn" onClick={() => set({ seed: Math.random().toString(36).slice(2, 8) })}>Shuffle order</button>
          </div>
          <small className="faint">The same seed always gives the same order, so a good sequence can be made again exactly.</small>

          <label className="field"><span>Background</span>
            <Seg label="Background" value={opts.background} onChange={(v: PauseOptions['background']) => set({ background: v })} options={[
              { value: 'streaks', label: 'Streaks' }, { value: 'speedlines', label: 'Speed lines' }, { value: 'rays', label: 'Sunburst' },
              { value: 'dots', label: 'Dots' }, { value: 'gradient', label: 'Gradient' },
            ]} />
          </label>
          <div className="row" style={{ gap: 14 }}>
            <label className="row" style={{ fontSize: 13 }}><input type="color" className="swatch" value={opts.bgColour} onChange={(e) => set({ bgColour: e.target.value })} aria-label="Background colour" />Background</label>
            <label className="row" style={{ fontSize: 13 }}><input type="color" className="swatch" value={opts.accent} onChange={(e) => set({ accent: e.target.value })} aria-label="Accent colour" />Accent</label>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => bgRef.current?.click()}><Icon name="image" size={14} />{bgFile ? 'Change background picture/video' : 'Use a background picture/video'}</button>
            {bgFile && <>
              <small className="faint grow" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bgFile.name}</small>
              <button className="btn sm ghost" onClick={() => chooseBg(null)}>Remove</button>
            </>}
            <input ref={bgRef} type="file" accept="image/*,video/*" hidden aria-label="Background picture or video"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) chooseBg(f); }} />
          </div>
          {bgFile && <small className="faint">Your background fills the frame behind the challenge (muted). The animated style is used again if you remove it.</small>}
          <label className="row"><input type="checkbox" checked={soundsOn} onChange={() => setSoundsOn(!soundsOn)} /> Tick sounds, with a pop on the target</label>
        </div>
      </div>
    </Dialog>
  );
}
