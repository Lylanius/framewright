import { describe, expect, it } from 'vitest';
import { createShapeClip, createTextClip, defaultShape } from '../../src/core/defaults';
import { motionState } from '../../src/core/motion';
import { parseProject, serializeProject } from '../../src/core/projectIO';
import { answerScale, answerSlots, buildQuiz, capsWidth, QUIZ_HINTS, QUIZ_TITLES, introSubtitle, isGridKind, ODD_TITLE, revealNoteStyle, shinyLayout, SHINY_GREEN, fitAnswerScale, DEFAULT_QUIZ, introLength, pictureScale, quizLength, roundLength, zoomCrop } from '../../src/core/quiz';
import { valueAt } from '../../src/core/keyframes';
import { maskValue } from '../../src/core/masks';
import { SFX, wavBytes } from '../../src/core/sfx';
import { artworkName, artworkUrl, dexRange, GENERATIONS, parseDex, pickDex } from '../../src/core/pokedex';
import { asymmetry, makeDetailEdits, opaqueBox } from '../../src/core/detailEdits';
import { hueFamily, mainHue, pickFakeShifts, pickTweak, recolour } from '../../src/core/shinyFakes';
import { tidyVoice, toMono } from '../../src/core/voiceTrim';
import { alignBox, distribute, snapBox } from '../../src/core/snap';
import { addOverlayClip, addUnderlayClip, findClip, mainTrackIndex, moveClipLayer, projectDuration } from '../../src/core/timeline';
import type { MediaItem } from '../../src/core/types';
import { parseColourRuns } from '../../src/engine/textRender';
import { media, sampleProject } from './helpers';

describe('text colour runs', () => {
  it('parses {colour|text} markup', () => {
    const r = parseColourRuns('{#ffcc00|A)} Charmander');
    expect(r.plain).toBe('A) Charmander');
    expect(r.colours!.slice(0, 3)).toEqual(['#ffcc00', '#ffcc00', null]);
    expect(parseColourRuns('plain text').colours).toBeNull();
    expect(parseColourRuns('{red|hi} and {#00ff00|bye}').plain).toBe('hi and bye');
  });
});

describe('smart guides', () => {
  it('snaps edges and centres to the frame and other layers', () => {
    const r = snapBox({ cx: 537, cy: 300, w: 100, h: 50 }, [], 1080, 1920, 8);
    expect(r.dx).toBe(3);
    expect(r.guidesX).toEqual([540]);
    const r2 = snapBox({ cx: 245, cy: 903, w: 100, h: 100 }, [{ cx: 400, cy: 900, w: 200, h: 100 }], 1080, 1920, 8);
    expect(r2.dx).toBe(5); // right edge 295 → the other layer's left edge 300
    expect(r2.guidesX).toEqual([300]);
    expect(r2.dy).toBe(-3); // centres line up
    expect(r2.guidesY).toContain(900);
    const far = snapBox({ cx: 100, cy: 100, w: 10, h: 10 }, [], 1080, 1920, 4);
    expect(far).toMatchObject({ dx: 0, dy: 0, guidesX: [], guidesY: [] });
  });
  it('aligns and distributes', () => {
    expect(alignBox({ cx: 500, cy: 500, w: 200, h: 100 }, { left: 0, top: 0, right: 1080, bottom: 1920 }, 'left')).toEqual({ cx: 100, cy: 500 });
    expect(alignBox({ cx: 500, cy: 500, w: 200, h: 100 }, { left: 0, top: 0, right: 1080, bottom: 1920 }, 'bottom')).toEqual({ cx: 500, cy: 1870 });
    const c = distribute([{ cx: 100, cy: 0, w: 100, h: 10 }, { cx: 700, cy: 0, w: 100, h: 10 }, { cx: 200, cy: 0, w: 100, h: 10 }], 'x');
    expect(c).toEqual([100, 700, 400]);
  });
});

describe('layers', () => {
  it('backgrounds go under everything and never become the main track', () => {
    const { p } = sampleProject();
    const mi = mainTrackIndex(p);
    const q = addUnderlayClip(p, createShapeClip(defaultShape('speedlines'), 0, 10));
    expect(mainTrackIndex(q)).toBe(mi);
    const bgIndex = q.tracks.findIndex((t) => t.role === 'background');
    expect(bgIndex).toBeGreaterThan(mi);
    // Survives save/load.
    expect(parseProject(serializeProject(q)).tracks[bgIndex].role).toBe('background');
  });
  it('brings forward and sends back', () => {
    const { p } = sampleProject();
    const a = createShapeClip(defaultShape('star'), 0, 3);
    const b = createShapeClip(defaultShape('heart'), 1, 3);
    let q = addOverlayClip(addOverlayClip(p, a), b); // b lands on a new top track
    const ia = () => findClip(q, a.id)!.trackIndex, ib = () => findClip(q, b.id)!.trackIndex;
    expect(ib()).toBeLessThan(ia());
    q = moveClipLayer(q, a.id, 'front')!;
    expect(ia()).toBeLessThan(ib());
    q = moveClipLayer(q, a.id, 'down')!;
    expect(ia()).toBeGreaterThan(ib());
    expect(moveClipLayer(q, a.id, 'down')).toBeNull(); // already just above the main footage
    expect(mainTrackIndex(q)).toBe(q.tracks.findIndex((t) => t.clips.some((c) => c.mediaId === 'A')));
  });
});

describe('design elements', () => {
  it('slam starts huge and settles', () => {
    const m = { in: 'slam' as const, out: 'none' as const, loop: 'none' as const, duration: 0.6, speed: 1 };
    expect(motionState(m, 0.01, 5).scale).toBeGreaterThan(3);
    expect(motionState(m, 1, 5).scale).toBeCloseTo(1);
  });
  it('the intro sting builds up, then hits as the title lands; a recorded shout comes on the hit', () => {
    const s = SFX.find((d) => d.id === 'sting')!.make(48000);
    const rms = (a: number, b: number) => { let t = 0; for (let i = a * 48000; i < b * 48000; i++) t += s[i] ** 2; return Math.sqrt(t / ((b - a) * 48000)); };
    expect(rms(0.4, 0.6)).toBeGreaterThan(rms(0.1, 0.3) * 1.5); // quieter swell, big hit
    expect(rms(0.4, 0.6)).toBeGreaterThan(rms(1.6, 1.95) * 4); // dies away
  });
  it('a voice recording is trimmed to the words and levelled', () => {
    const rate = 8000, sig = new Float32Array(rate * 3);
    for (let i = 0; i < sig.length; i++) sig[i] = (Math.random() - 0.5) * 0.004; // room hiss
    for (let i = rate; i < rate * 1.5; i++) sig[i] = 0.3 * Math.sin(i / 3); // "who's that…" from 1.0 s to 1.5 s
    const out = tidyVoice(sig, rate);
    expect(out.length / rate).toBeGreaterThan(0.5);
    expect(out.length / rate).toBeLessThan(0.8); // 0.5 s of words + a short breath either side
    let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeCloseTo(0.9, 1);
    expect(Math.abs(out[0])).toBeLessThan(0.01);
    expect(tidyVoice(new Float32Array(100), rate).length).toBe(0);
    expect(Array.from(toMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });
  it('sound effects are clean, normalised WAVs', () => {
    for (const d of SFX) {
      const s = d.make(48000);
      expect(s.length).toBe(Math.round(d.seconds * 48000));
      let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v));
      expect(peak, d.id).toBeGreaterThan(0.3);
      expect(peak, d.id).toBeLessThanOrEqual(0.81);
      // Starts and ends silent (no clicks).
      expect(Math.abs(s[0]), d.id).toBeLessThan(0.01);
      expect(Math.abs(s[s.length - 1]), d.id).toBeLessThan(0.01);
      expect(Number.isFinite(s.reduce((a, v) => a + v, 0))).toBe(true);
    }
    const w = wavBytes(new Float32Array([0, 0.5, -0.5]), 48000);
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
    expect(w.length).toBe(44 + 6);
  });
});

describe('quiz maker', () => {
  const pic = (id: string): MediaItem => ({ ...media(id, 0, 'image'), width: 800, height: 800 });
  it('builds rounds with a hidden picture, answers, a green right answer and sounds', () => {
    const { p } = sampleProject();
    const before = projectDuration(p);
    const tick = media('tick', 0.12, 'audio'), tock = media('tock', 0.12, 'audio'), ding = media('ding', 1.6, 'audio'), whoosh = media('wh', 0.7, 'audio');
    const q0 = { ...p, media: [...p.media, pic('P1'), pic('P2'), tick, tock, ding, whoosh] };
    const r = buildQuiz(q0, [
      { picture: pic('P1'), answers: ['Aa', 'Bb', 'Cc', 'Dd'], correct: 3 },
      { picture: pic('P2'), answers: ['Yes', 'No'], correct: 0 },
    ], { ...DEFAULT_QUIZ, intro: false, hide: 'silhouette', background: 'speedlines', sounds: { tick, tock, ding, whoosh } });
    const len = roundLength(DEFAULT_QUIZ);
    expect(r.start).toBeCloseTo(before);
    expect(r.end - r.start).toBeCloseTo(len * 2);
    const all = r.project.tracks.flatMap((t) => t.clips);
    // Picture hidden until the reveal, then shown.
    const p1 = all.find((c) => c.mediaId === 'P1')!;
    const fx = p1.effects.find((e) => e.type === 'silhouette')!;
    const keys = p1.keyframes[`fx.${fx.id}.amount`]!;
    expect(keys[0].v).toBe(100);
    expect(keys[keys.length - 1].v).toBe(0);
    expect(p1.start + keys[1].t).toBeCloseTo(before + 1 + DEFAULT_QUIZ.thinkSeconds);
    // Answers: 4 + 2 buttons, plus 2 green ones.
    const answers = all.filter((c) => c.text?.backgroundFull);
    expect(answers).toHaveLength(8);
    const green = answers.filter((c) => c.text!.background === '#3ddc84');
    expect(green).toHaveLength(2);
    expect(green[0].text!.content).toContain('D)');
    expect(green[0].text!.content).toContain('Dd');
    // Sounds: one whoosh + ticks + one ding per round, no overlaps on a track.
    const ticks = all.filter((c) => c.mediaId === 'tick' || c.mediaId === 'tock');
    expect(ticks).toHaveLength(Math.floor(DEFAULT_QUIZ.thinkSeconds) * 2);
    expect(all.filter((c) => c.mediaId === 'tock').length).toBe(Math.floor(Math.floor(DEFAULT_QUIZ.thinkSeconds) / 2) * 2);
    for (const t of r.project.tracks) {
      const cs = t.clips.slice().sort((a, b) => a.start - b.start);
      for (let i = 1; i < cs.length; i++) expect(cs[i].start, t.name).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6);
    }
    // Background under everything; main track unchanged.
    expect(r.project.tracks.some((t) => t.role === 'background' && t.clips.some((c) => c.shape?.type === 'speedlines'))).toBe(true);
    expect(mainTrackIndex(r.project)).toBe(r.project.tracks.findIndex((t) => t.clips.some((c) => c.mediaId === 'A')));
    expect(pictureScale(q0, pic('P1'), 540)).toBeCloseTo(0.5);
    void createTextClip;
  });
  it('with the sting, it starts with the intro and a recorded shout comes on the hit', () => {
    const { p } = sampleProject();
    const before = projectDuration(p);
    const sting = media('sting', 2, 'audio'), voice = media('voice', 2, 'audio');
    const r = buildQuiz({ ...p, media: [...p.media, pic('P1'), sting, voice] }, [{ picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0 }], { ...DEFAULT_QUIZ, sounds: { sting, introVoice: voice } });
    const all = r.project.tracks.flatMap((t) => t.clips);
    expect(all.find((c) => c.mediaId === 'sting')!.start).toBeCloseTo(before);
    expect(all.find((c) => c.mediaId === 'voice')!.start).toBeCloseTo(before + 0.4);
    expect(DEFAULT_QUIZ.introSound).toBe('boom');
    expect(DEFAULT_QUIZ.title).toBe("WHO'S THAT\nPOKÉMON?");
  });
  it('when the quiz opens the video, the very first frame is the finished title card (the cover)', () => {
    const { p } = sampleProject();
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: [pic('P1')] };
    expect(projectDuration(empty)).toBe(0);
    const r = buildQuiz(empty, [{ picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0 }], { ...DEFAULT_QUIZ, sounds: {} });
    const all = r.project.tracks.flatMap((t) => t.clips);
    const frame = 1 / empty.settings.fps;
    const cover = all.find((c) => c.name === 'Cover title')!;
    expect(cover.start).toBe(0);
    expect(cover.duration).toBeCloseTo(frame);
    expect(cover.text!.content).toBe(DEFAULT_QUIZ.title);
    expect(cover.motion!.in).toBe('none'); // already in place, not mid-animation
    expect(all.find((c) => c.name === 'Cover starburst')!.duration).toBeCloseTo(frame);
    const slam = all.find((c) => c.motion?.in === 'slam')!;
    expect(slam.start).toBeCloseTo(frame); // then the slam plays as before
    expect(r.end - r.start).toBeCloseTo(quizLength(DEFAULT_QUIZ, 1)); // same total length
    for (const t of r.project.tracks) { const cs = [...t.clips].sort((a, b) => a.start - b.start); for (let i = 1; i < cs.length; i++) expect(cs[i].start).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6); }
  });
  it('intro can show the round number or your own text under the title', () => {
    expect(introSubtitle({ introSub: 'round', introText: '', firstRound: 8 }, 1)).toBe('Round 8');
    expect(introSubtitle({ introSub: 'round', introText: '', firstRound: 8 }, 3)).toBe('Rounds 8–10');
    expect(introSubtitle({ introSub: 'custom', introText: ' Gen 1 edition ', firstRound: 8 }, 1)).toBe('Gen 1 edition');
    expect(introSubtitle({ introSub: 'none', introText: 'x', firstRound: 8 }, 1)).toBe('');
    const { p } = sampleProject();
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: [pic('P1')] };
    const build = (o: Partial<typeof DEFAULT_QUIZ>) => buildQuiz(empty, [{ picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0 }], { ...DEFAULT_QUIZ, ...o, sounds: {} }).project.tracks.flatMap((t) => t.clips);
    const all = build({ firstRound: 8 });
    const sub = all.find((c) => c.name === 'Intro subtitle')!;
    expect(sub.text!.content).toBe('Round 8');
    expect(sub.transform.y).toBeGreaterThan(0.05); // below the centred title
    expect(sub.start).toBeGreaterThan(0.4); // after the title has landed
    expect(all.find((c) => c.name === 'Cover subtitle')!.start).toBe(0); // and it's on the cover frame
    expect(build({ introSub: 'custom', introText: 'Gen 1 edition' }).find((c) => c.name === 'Intro subtitle')!.text!.content).toBe('Gen 1 edition');
    expect(build({ introSub: 'none' }).some((c) => c.name === 'Intro subtitle')).toBe(false);
    expect(build({ introSub: 'custom', introText: '  ' }).some((c) => c.name === 'Intro subtitle')).toBe(false);
  });
  it('spot the real shiny: four cards A–D, the real one sparkles and its button turns green', () => {
    const { p } = sampleProject();
    const four = ['N', 'S', 'F1', 'F2'].map((id) => pic(id));
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: four };
    const o = { ...DEFAULT_QUIZ, kind: 'shiny' as const, title: 'SPOT THE\nREAL SHINY!', intro: false, sounds: {} };
    const r = buildQuiz(empty, [{ picture: four[0], answers: [], correct: 2, variants: four }], o);
    const all = r.project.tracks.flatMap((t) => t.clips);
    const thinkEnd = 1 + o.thinkSeconds;
    // Four pictures, each on its own card, laid out 2 × 2 inside the frame.
    const pics = four.map((m) => all.find((c) => c.mediaId === m.id && !c.name.startsWith('Cover'))!);
    expect(new Set(pics.map((c) => `${c.transform.x.toFixed(2)},${c.transform.y.toFixed(2)}`)).size).toBe(4);
    const { width: W, height: H } = empty.settings;
    const L = shinyLayout(W, H);
    for (const t of L.tiles) { expect(Math.abs(t.x) + L.tile / 2 / W).toBeLessThan(0.5); expect(Math.abs(t.y) + L.tile / 2 / H).toBeLessThan(0.3); }
    expect(shinyLayout(1920, 1080).tiles.every((t) => t.y === shinyLayout(1920, 1080).tiles[0].y)).toBe(true); // wide video: one row
    // Letters A–D as badges, plus A–D buttons.
    for (const ch of 'ABCD') expect(all.filter((c) => c.text?.content === ch).length).toBeGreaterThanOrEqual(2);
    // Reveal: wrong pictures fade back, the right one doesn't.
    pics.forEach((c, i) => expect(!!c.keyframes.opacity).toBe(i !== 2));
    // Winning button: solid green with white text, replacing the white one.
    const green = all.find((c) => c.text?.background === SHINY_GREEN)!;
    expect(SHINY_GREEN).toBe('#00E676');
    expect(green.text).toMatchObject({ content: 'C', color: '#ffffff' });
    expect(green.start).toBeCloseTo(thinkEnd);
    // Sparkles + glow on the right card, from the reveal.
    const sp = all.find((c) => c.shape?.type === 'sparkles')!;
    expect(sp.start).toBeCloseTo(thinkEnd);
    expect(sp.transform.x).toBeCloseTo(pics[2].transform.x);
    expect(sp.transform.y).toBeCloseTo(pics[2].transform.y);
    expect(all.find((c) => c.name === 'Shiny glow')!.shape!.stroke).toBe(SHINY_GREEN);
    for (const t of r.project.tracks) { const cs = [...t.clips].sort((a, b) => a.start - b.start); for (let i = 1; i < cs.length; i++) expect(cs[i].start).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6); }
  });
  it('spot the shiny: the cover frame is round 1’s question with the title and all four options shown', () => {
    const { p } = sampleProject();
    const four = ['N', 'S', 'F1', 'F2'].map((id) => pic(id));
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: four };
    for (const intro of [true, false]) {
      const o = { ...DEFAULT_QUIZ, kind: 'shiny' as const, title: 'SPOT THE\nREAL SHINY!', intro, sounds: {} };
      const r = buildQuiz(empty, [{ picture: four[0], answers: [], correct: 1, variants: four }], o);
      const all = r.project.tracks.flatMap((t) => t.clips);
      const atZero = all.filter((c) => c.start === 0 && c.duration > 0);
      const frame = 1 / empty.settings.fps;
      // The title, sharp (no animation), at the top.
      const title = atZero.find((c) => c.text?.content === o.title)!;
      expect(title.motion?.in ?? 'none').toBe('none');
      expect(title.transform.y).toBeLessThan(-0.3);
      if (intro) expect(title.duration).toBeCloseTo(frame);
      // All four pictures, cards, letters and buttons, fully shown.
      expect(four.every((m) => atZero.some((c) => c.mediaId === m.id))).toBe(true);
      // With an intro: one still "cover" frame. Without: round 1 itself is fully on screen from the first frame.
      expect(atZero.filter((c) => c.name.startsWith(intro ? 'Cover card' : 'Card '))).toHaveLength(4);
      for (const ch of 'ABCD') expect(atZero.filter((c) => c.text?.content === ch)).toHaveLength(2); // badge + button
      if (!intro) {
        expect(all.some((c) => c.name.startsWith('Cover'))).toBe(false);
        expect(title.duration).toBeGreaterThan(5); // the real title, not a one-frame still
      }
      for (const c of atZero) {
        // Fully shown now (the wrong ones only fade at the reveal).
        expect(c.keyframes.opacity?.[0].v ?? 1, c.name).toBe(1);
        if (c.keyframes.opacity) expect(c.keyframes.opacity[1].t, c.name).toBeGreaterThan(5);
        expect(c.motion?.in ?? 'none', c.name).toBe('none');
      }
      // Not the intro's title card, and no green "right answer" yet.
      expect(all.some((c) => c.name === 'Cover starburst')).toBe(false);
      expect(atZero.some((c) => c.text?.background === SHINY_GREEN)).toBe(false);
      // Nothing overlaps on a track.
      for (const t of r.project.tracks) { const cs = [...t.clips].sort((a, b) => a.start - b.start); for (let i = 1; i < cs.length; i++) expect(cs[i].start, t.name).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6); }
    }
  });
  it('odd one out: four cards, the odd one glows green with its reveal note; no shiny sparkles', () => {
    const { p } = sampleProject();
    const four = ['ODD', 'M1', 'M2', 'M3'].map((id) => pic(id));
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: [...four, media('ding', 1, 'audio'), media('sparkle', 1.6, 'audio')] };
    expect(isGridKind('odd')).toBe(true);
    expect(isGridKind('guess')).toBe(false);
    expect(ODD_TITLE).toBe('ODD ONE OUT!');
    const o = { ...DEFAULT_QUIZ, kind: 'odd' as const, title: ODD_TITLE, intro: false };
    const sounds = { ding: empty.media[4], sparkle: empty.media[5] };
    // The odd one is shown at C (index 2).
    const order = [four[1], four[2], four[0], four[3]];
    const r = buildQuiz(empty, [{ picture: order[0], answers: [], correct: 2, variants: order, note: 'Only dragon-type' }], { ...o, sounds });
    const all = r.project.tracks.flatMap((t) => t.clips);
    const thinkEnd = 1 + o.thinkSeconds;
    const pics = order.map((m) => all.find((c) => c.mediaId === m.id && !c.name.startsWith('Cover'))!);
    pics.forEach((c, i) => expect(!!c.keyframes.opacity, `picture ${i}`).toBe(i !== 2)); // the matches fade back
    const green = all.find((c) => c.text?.background === SHINY_GREEN)!;
    expect(green.text).toMatchObject({ content: 'C', color: '#ffffff' });
    expect(green.start).toBeCloseTo(thinkEnd);
    const glow = all.find((c) => c.name === 'Odd one out glow')!;
    expect([glow.transform.x, glow.transform.y]).toEqual([pics[2].transform.x, pics[2].transform.y]);
    expect(all.some((c) => c.shape?.type === 'sparkles')).toBe(false);
    // Reveal note: on the winning card's bottom edge, after the reveal, on top of everything.
    const note = all.find((c) => c.name === 'Reveal note')!;
    expect(note.text).toMatchObject({ content: 'Only dragon-type', uppercase: true, color: '#ffffff' });
    expect(note.transform.x).toBeCloseTo(pics[2].transform.x);
    const L = shinyLayout(empty.settings.width, empty.settings.height);
    expect(note.transform.y).toBeCloseTo(pics[2].transform.y + L.tile / 2 / empty.settings.height);
    expect(note.start).toBeGreaterThan(thinkEnd);
    const order2 = r.project.tracks.findIndex((t) => t.clips.includes(note)), cardTrack = r.project.tracks.findIndex((t) => t.clips.some((c) => c.name === 'Card C'));
    expect(order2).toBeLessThan(cardTrack); // earlier in the list = drawn on top
    // A chime, not the shiny sparkle.
    const reveal = r.project.tracks.flatMap((t) => t.clips).filter((c) => c.kind === 'audio' && Math.abs(c.start - thinkEnd) < 0.01);
    expect(reveal.map((c) => c.mediaId)).toEqual(['ding']);
    // No note → no label.
    const r2 = buildQuiz(empty, [{ picture: order[0], answers: [], correct: 0, variants: order, note: '  ' }], { ...o, sounds });
    expect(r2.project.tracks.flatMap((t) => t.clips).some((c) => c.name === 'Reveal note')).toBe(false);
    // Cover frame = round 1's question, like spot the shiny.
    const withIntro = buildQuiz(empty, [{ picture: order[0], answers: [], correct: 2, variants: order }], { ...o, intro: true, sounds: {} });
    const atZero = withIntro.project.tracks.flatMap((t) => t.clips).filter((c) => c.start === 0);
    expect(atZero.find((c) => c.text?.content === ODD_TITLE)).toBeTruthy();
    expect(atZero.filter((c) => c.name.startsWith('Cover card'))).toHaveLength(4);
    for (const t of r.project.tracks) { const cs = [...t.clips].sort((a, b) => a.start - b.start); for (let i = 1; i < cs.length; i++) expect(cs[i].start).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6); }
  });
  it('reveal note: always one line (smaller letters for long notes), always inside the frame', () => {
    const W = 1080, H = 1920, L = shinyLayout(W, H);
    expect(capsWidth('FRIENDSHIP EVOLUTION', 100)).toBeCloseTo(1372, -1); // matches the real font
    for (const x of [L.tiles[0].x, L.tiles[1].x]) {
      const check = (note: string) => {
        const st = revealNoteStyle(note, L.tile, W, x);
        expect(st.content).not.toContain('\n');
        expect(st.singleLine).toBe(true);
        expect(st.backgroundBlock).toBe(true);
        const w = capsWidth(st.content!, st.fontSize!) + 2 * (st.backgroundPadding! + st.backgroundBorderWidth!);
        expect(Math.abs(x) * W + w / 2, st.content).toBeLessThanOrEqual(W / 2);
        // The line fits the renderer's box, so it isn't shrunk or wrapped further.
        expect(capsWidth(st.content!, st.fontSize!)).toBeLessThan(st.boxWidth! * W);
        return st;
      };
      expect(check('Friendship evolution').fontSize).toBeGreaterThanOrEqual(Math.round(L.tile * 0.068));
      check('NOT FLYING-TYPE'); check('GEN 2 POKÉMON'); check('FAKE RECOLOR');
      const long = check('The only one that can’t evolve by trading');
      expect(long.fontSize).toBeLessThan(check('Friendship evolution').fontSize!);
    }
  });
  it('spot the fake shiny and detail detective: titles, question line, winner glow; mistakes circled on the wrong cards', () => {
    expect(QUIZ_TITLES.fake).toBe('SPOT THE\nFAKE SHINY!');
    expect(QUIZ_TITLES.detail).toBe('DETAIL\nDETECTIVE!');
    const { p } = sampleProject();
    const four = ['A1', 'B1', 'C1', 'D1'].map((id) => pic(id));
    const empty = { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: [] })), media: four };
    const thinkEnd = 1 + DEFAULT_QUIZ.thinkSeconds;
    // Spot the fake: the fake (at D) glows green; no sparkles; the question line says what to look for.
    const fake = buildQuiz(empty, [{ picture: four[0], answers: [], correct: 3, variants: four }], { ...DEFAULT_QUIZ, kind: 'fake', title: QUIZ_TITLES.fake, intro: false, sounds: {} });
    const fc = fake.project.tracks.flatMap((t) => t.clips);
    expect(fc.find((c) => c.name === 'Fake glow')).toBeTruthy();
    expect(fc.some((c) => c.shape?.type === 'sparkles')).toBe(false);
    expect(fc.find((c) => c.text?.content === `Round 1 · ${QUIZ_HINTS.fake}`)).toBeTruthy();
    expect(fc.find((c) => c.text?.background === SHINY_GREEN)!.text!.content).toBe('D');
    // Detail detective: the real one (B) glows; A, C, D each get a red ring round their mistake, on top of the card.
    const marks = [{ x: 0.1, y: 0.2, w: 0.2, h: 0.1 }, null, { x: 0.6, y: 0.6, w: 0.1, h: 0.1 }, { x: 0.45, y: 0.05, w: 0.1, h: 0.15 }];
    const det = buildQuiz(empty, [{ picture: four[0], answers: [], correct: 1, variants: four, marks }], { ...DEFAULT_QUIZ, kind: 'detail', title: QUIZ_TITLES.detail, intro: false, sounds: {} });
    const dc = det.project.tracks.flatMap((t) => t.clips);
    expect(dc.find((c) => c.name === 'Real one glow')).toBeTruthy();
    expect(dc.find((c) => c.text?.content === `Round 1 · ${QUIZ_HINTS.detail}`)).toBeTruthy();
    const rings = dc.filter((c) => c.name.startsWith('Mistake'));
    expect(rings.map((c) => c.name).sort()).toEqual(['Mistake A', 'Mistake C', 'Mistake D']);
    const L = shinyLayout(empty.settings.width, empty.settings.height);
    const box = L.tile * 0.8, W = empty.settings.width, H = empty.settings.height;
    const a = rings.find((c) => c.name === 'Mistake A')!;
    expect(a.shape!.type).toBe('ellipse');
    expect(a.start).toBeGreaterThan(thinkEnd);
    expect(a.transform.x).toBeCloseTo(L.tiles[0].x + ((0.1 + 0.1 - 0.5) * box) / W);
    expect(a.transform.y).toBeCloseTo(L.tiles[0].y + ((0.2 + 0.05 - 0.5) * box) / H);
    expect(a.keyframes.opacity).toBeUndefined(); // the ring isn't faded with its card
    const ringTrack = det.project.tracks.findIndex((t) => t.clips.includes(a)), cardTrack = det.project.tracks.findIndex((t) => t.clips.some((c) => c.name === 'Card A'));
    expect(ringTrack).toBeLessThan(cardTrack); // drawn on top
    // Wrong cards fade less (to 60%), so the mistakes still show under the rings.
    const cardA = dc.find((c) => c.name === 'Card A')!;
    expect(cardA.keyframes.opacity!.at(-1)!.v).toBe(0.6);
    for (const t of det.project.tracks) { const cs = [...t.clips].sort((x, y) => x.start - y.start); for (let i = 1; i < cs.length; i++) expect(cs[i].start).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6); }
  });
  it('detail detective edits: three copies, one small mistake each, in the place it says', () => {
    // A yellow round body with a dark outline, two red cheeks and a blue gem.
    const N = 200, data = new Uint8ClampedArray(N * N * 4);
    const put = (x: number, y: number, c: number[]) => { const i = (y * N + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - 100, y - 100);
      if (d < 80) put(x, y, d > 76 ? [20, 20, 20] : [250, 215, 60]);
      if (Math.hypot(x - 60, y - 110) < 12 || Math.hypot(x - 140, y - 110) < 12) put(x, y, [230, 50, 50]);
      if (Math.hypot(x - 100, y - 55) < 9) put(x, y, [40, 90, 230]);
    }
    let seed = 3;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const { images, edits } = makeDetailEdits({ data, width: N, height: N }, 3, rand, { kinds: ['colour', 'missing'] });
    expect(images).toHaveLength(3);
    expect(edits).toHaveLength(3);
    const spots = new Set<string>();
    images.forEach((im, k) => {
      let changed = 0, outside = 0;
      const b = edits[k].box;
      for (let i = 0; i < N * N; i++) {
        if (im.data[i * 4] === data[i * 4] && im.data[i * 4 + 1] === data[i * 4 + 1] && im.data[i * 4 + 2] === data[i * 4 + 2]) continue;
        changed++;
        const x = (i % N) / N, y = Math.floor(i / N) / N;
        if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) outside++;
      }
      expect(changed, `edit ${k}`).toBeGreaterThan(150); // big enough to spot
      expect(changed, `edit ${k}`).toBeLessThan(N * N * 0.1); // but a detail, not the whole picture
      expect(outside, `edit ${k}`).toBe(0); // the circle goes round all of it
      spots.add(`${Math.round(b.x * 10)},${Math.round(b.y * 10)}`);
      expect(['Wrong colour', 'Missing detail']).toContain(edits[k].label);
    });
    expect(spots.size).toBe(3); // three different places
    // The outline is never touched.
    for (const im of images) for (let i = 0; i < N * N; i++) if (data[i * 4] === 20 && data[i * 4 + 3] === 255) expect(im.data[i * 4]).toBe(20);
  });
  it('detail detective: a detail drawn bigger, or the whole picture mirrored (only when that would show)', () => {
    // A lopsided creature: body, a big ear on the left, an eye and a red cheek on the right.
    const N = 200;
    const make = (lopsided: boolean) => {
      const data = new Uint8ClampedArray(N * N * 4);
      const put = (x: number, y: number, c: number[]) => { const i = (y * N + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; };
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const d = Math.hypot(x - 100, y - 110);
        if (d < 70) put(x, y, d > 66 ? [20, 20, 20] : [250, 215, 60]);
        if (lopsided && Math.hypot(x - 45, y - 45) < 28) put(x, y, [250, 215, 60]);
        if (Math.hypot(x - (lopsided ? 125 : 100), y - 95) < 10) put(x, y, [40, 40, 40]);
        if (Math.hypot(x - (lopsided ? 140 : 100), y - 130) < 13) put(x, y, [230, 50, 50]);
      }
      return { data, width: N, height: N };
    };
    let seed = 11;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const inBox = (src: Uint8ClampedArray, out: Uint8ClampedArray, b: { x: number; y: number; w: number; h: number }) => {
      let changed = 0, outside = 0;
      for (let i = 0; i < N * N; i++) {
        if ([0, 1, 2, 3].every((c) => out[i * 4 + c] === src[i * 4 + c])) continue;
        changed++;
        const x = (i % N) / N, y = Math.floor(i / N) / N;
        if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) outside++;
      }
      return { changed, outside };
    };
    const lop = make(true);
    // Mirrored: flipped about its own middle, the circle goes round the whole picture.
    const m = makeDetailEdits(lop, 1, rand, { kinds: ['mirror'] });
    expect(m.edits[0].label).toBe('Mirrored');
    const box = opaqueBox(lop)!;
    const at = (x: number, y: number) => m.images[0].data[(y * N + x) * 4 + 3];
    expect(at(45, 45)).toBe(0); // the ear has gone from the left…
    expect(at(box.x0 + box.x1 - 45, 45)).toBe(255); // …to the right
    expect(inBox(lop.data, m.images[0].data, m.edits[0].box).outside).toBe(0);
    // Bigger: each copy has one spot magnified, and nothing changes outside its circle.
    const b = makeDetailEdits(lop, 3, rand, { kinds: ['bigger'] });
    expect(b.edits.map((e) => e.label)).toEqual(['Wrong size', 'Wrong size', 'Wrong size']);
    b.images.forEach((im, k) => {
      const r = inBox(lop.data, im.data, b.edits[k].box);
      expect(r.changed, `bigger ${k}`).toBeGreaterThan(60);
      expect(r.changed, `bigger ${k}`).toBeLessThan(N * N * 0.1);
      expect(r.outside, `bigger ${k}`).toBe(0);
    });
    // A symmetric picture is never mirrored (the flip wouldn't show); a lopsided one sometimes is, at most once.
    expect(asymmetry(make(false), opaqueBox(make(false))!)).toBeLessThan(0.05);
    expect(asymmetry(lop, box)).toBeGreaterThan(0.15);
    let mirroredSets = 0;
    for (let k = 0; k < 12; k++) {
      expect(makeDetailEdits(make(false), 3, rand).edits.some((e) => e.kind === 'mirror')).toBe(false);
      const e = makeDetailEdits(lop, 3, rand).edits;
      expect(e).toHaveLength(3);
      const n = e.filter((x) => x.kind === 'mirror').length;
      expect(n).toBeLessThanOrEqual(1);
      mirroredSets += n;
    }
    expect(mirroredSets).toBeGreaterThan(0);
  });
  it('generations: every number once, picks skip ones already used', () => {
    expect(dexRange(1)).toHaveLength(151);
    expect(dexRange(9).at(-1)).toBe(1025);
    expect(dexRange(0)).toHaveLength(1025);
    for (let g = 1; g < GENERATIONS.length; g++) expect(GENERATIONS[g].from).toBe(GENERATIONS[g - 1].to + 1);
    expect(pickDex(2, 3, [], 'dex')).toEqual([152, 153, 154]);
    expect(pickDex(2, 3, [152, 153], 'dex')).toEqual([154, 155, 156]);
    const r = pickDex(3, 20, [252, 253]);
    expect(new Set(r).size).toBe(20);
    expect(r.every((n) => n >= 254 && n <= 386)).toBe(true);
    expect(pickDex(1, 5, dexRange(1))).toEqual([]); // all used
  });
  it('Pokédex numbers and artwork addresses', () => {
    expect(parseDex('25')).toBe(25);
    expect(parseDex(' #006 ')).toBe(6);
    expect(parseDex('10034')).toBe(10034);
    for (const bad of ['', '0', 'pikachu', '2.5', '-3', '123456']) expect(parseDex(bad), bad).toBeNull();
    expect(artworkUrl(25)).toBe('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png');
    expect(artworkUrl(25, true)).toBe('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/shiny/25.png');
    expect(artworkName(6, true)).toBe('Pokédex #006 shiny.png');
  });
  it('shiny decoys: colours picked well away from the normal and the real shiny', () => {
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const shift of [0, 40, 120, 180, 300]) {
      // Different every time, but always far enough apart.
      const pairs = new Set<string>();
      for (let n = 0; n < 40; n++) {
        const [a, b] = pickFakeShifts(shift, rand);
        pairs.add([a, b].sort((x, y) => x - y).join('/'));
        const far = (x: number, y: number) => { const d = Math.abs(x - y) % 360; return Math.min(d, 360 - d); };
        for (const d of [far(a, 0), far(b, 0), far(a, shift), far(b, shift), far(a, b)]) expect(d, `shift ${shift}`).toBeGreaterThanOrEqual(50);
      }
      expect(pairs.size, `variety for shift ${shift}`).toBeGreaterThanOrEqual(8);
      const t = pickTweak(rand);
      expect(t.sat).toBeGreaterThanOrEqual(0.85); expect(t.sat).toBeLessThanOrEqual(1.2);
      expect(Math.abs(t.light)).toBeLessThanOrEqual(0.06);
      const [a, b] = pickFakeShifts(shift, rand);
      const far = (x: number, y: number) => { const d = Math.abs(x - y) % 360; return Math.min(d, 360 - d); };
      for (const d of [far(a, 0), far(b, 0), far(a, shift), far(b, shift), far(a, b)]) expect(d, `shift ${shift}`).toBeGreaterThanOrEqual(50);
    }
    // Knowing the picture's colour, each decoy is a different colour family:
    // an orange creature with a lime-green shiny never gets a green decoy.
    for (let n = 0; n < 60; n++) {
      const base = 30, shinyShift = 50; // orange → lime green
      const [a, b] = pickFakeShifts(shinyShift, rand, 50, base);
      const fam = [hueFamily(base), hueFamily(base + shinyShift), hueFamily(base + a), hueFamily(base + b)];
      expect(new Set(fam).size, fam.join(',')).toBe(4);
    }
    expect(hueFamily(120)).toBe('green'); expect(hueFamily(150)).toBe('green'); expect(hueFamily(220)).toBe('blue'); expect(hueFamily(-10)).toBe('red');
    // An orange pixel turned 120° becomes green; see-through pixels are left alone.
    const px = new Uint8ClampedArray([255, 128, 0, 255, 10, 20, 30, 0]);
    expect(mainHue(px).hue).toBeCloseTo(30, 0);
    recolour(px, 120);
    expect(px[1]).toBeGreaterThan(px[0]);
    expect(Array.from(px.slice(4))).toEqual([10, 20, 30, 0]);
    // A grey character has no colour to turn, so it's tinted instead.
    const grey = new Uint8ClampedArray([128, 128, 128, 255]);
    expect(mainHue(grey).saturation).toBe(0);
    recolour(grey, 240, true);
    expect(grey[2]).toBeGreaterThan(grey[0] + 30);
  });
  it('a very short intro (0.5 s): title still slams in, the boom and sting still land with it', () => {
    const { p } = sampleProject();
    const before = projectDuration(p);
    const boom = media('boom', 1.2, 'audio'), sting = media('sting', 2, 'audio');
    const o = { ...DEFAULT_QUIZ, introSeconds: 0.5 };
    expect(introLength(o)).toBe(0.5);
    expect(introLength({ ...o, introSeconds: 0.2 })).toBe(0.5); // never shorter than half a second
    const build = (sounds: object) => buildQuiz({ ...p, media: [...p.media, pic('P1'), boom, sting] }, [{ picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0 }], { ...o, sounds }).project.tracks.flatMap((t) => t.clips);
    const all = build({ boom });
    const title = all.find((c) => c.motion?.in === 'slam')!;
    expect(title.motion!.duration).toBeLessThanOrEqual(0.5);
    const landsAt = title.start + title.motion!.duration * 0.63;
    expect(all.find((c) => c.mediaId === 'boom')!.start).toBeCloseTo(landsAt);
    expect(landsAt - before).toBeLessThan(0.5);
    // Round 1 starts half a second in.
    expect(all.find((c) => c.mediaId === 'P1')!.start).toBeCloseTo(before + 0.5 + 0.35);
    const sub = all.find((c) => c.name === 'Intro subtitle')!;
    expect(sub.start - before).toBeLessThan(0.5);
    // Sting: its build-up is trimmed so the hit (0.38 s into the file) still lands with the title.
    const st = build({ sting }).find((c) => c.mediaId === 'sting')!;
    expect(st.start).toBeCloseTo(before);
    expect(st.start - st.sourceIn + 0.38).toBeCloseTo(landsAt);
  });
  it('adds an intro that slams the title in, then crossfades into round 1', () => {
    const { p } = sampleProject();
    const before = projectDuration(p);
    const boom = media('boom', 1.2, 'audio'), voice = media('voice', 2, 'audio');
    const r = buildQuiz({ ...p, media: [...p.media, pic('P1'), boom, voice] }, [
      { picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 1 },
    ], { ...DEFAULT_QUIZ, sounds: { boom, introVoice: voice } });
    const intro = introLength(DEFAULT_QUIZ);
    expect(intro).toBe(2.5);
    expect(r.end - r.start).toBeCloseTo(quizLength(DEFAULT_QUIZ, 1));
    expect(quizLength(DEFAULT_QUIZ, 1)).toBeCloseTo(intro + roundLength(DEFAULT_QUIZ));
    const all = r.project.tracks.flatMap((t) => t.clips);
    // Intro title: centred, slams in, fades out over the start of round 1.
    const titles = all.filter((c) => c.text?.content === DEFAULT_QUIZ.title);
    const introTitle = titles.find((c) => c.start === before)!;
    expect(introTitle.transform.y).toBe(0);
    expect(introTitle.motion).toMatchObject({ in: 'slam', out: 'fade' });
    const roundTitle = titles.find((c) => c.start > before)!;
    expect(roundTitle.start).toBeCloseTo(before + intro);
    expect(introTitle.start + introTitle.duration).toBeGreaterThan(roundTitle.start); // overlap = crossfade
    expect(roundTitle.motion?.in).toBe('fade');
    // Starbursts: one for the intro, one behind the picture for the rounds.
    expect(all.filter((c) => c.shape?.type === 'starburst')).toHaveLength(2);
    // Round starts after the intro (picture pops in 0.35 s into the round).
    expect(all.find((c) => c.mediaId === 'P1')!.start).toBeCloseTo(before + intro + 0.35);
    // Boom as the title lands, voice at the start.
    expect(all.find((c) => c.mediaId === 'boom')!.start).toBeCloseTo(before + 0.38);
    expect(all.find((c) => c.mediaId === 'voice')!.start).toBeCloseTo(before + 0.1);
    // Streaks background covers intro + rounds.
    const bg = all.find((c) => c.shape?.type === 'streaks')!;
    expect(bg.start).toBeCloseTo(before);
    expect(bg.duration).toBeCloseTo(r.end - r.start);
    for (const t of r.project.tracks) {
      const cs = t.clips.slice().sort((a, b) => a.start - b.start);
      for (let i = 1; i < cs.length; i++) expect(cs[i].start, t.name).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6);
    }
  });
  it('zoomed-in question: close-up of the chosen spot, then zooms out to the whole picture', () => {
    // Square crop around the focus, clamped inside the picture.
    const c = zoomCrop({ width: 1000, height: 500 }, { x: 0.9, y: 0.1 }, 4);
    expect(1 - c.left - c.right).toBeCloseTo(0.125); // 125 px of 1000
    expect(1 - c.top - c.bottom).toBeCloseTo(0.25);  // 125 px of 500
    expect(c.left + 0.125).toBeLessThanOrEqual(1 + 1e-9);
    expect(c.top).toBe(0);
    const { p } = sampleProject();
    const before = projectDuration(p);
    const r = buildQuiz({ ...p, media: [...p.media, pic('P1')] }, [
      { picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0, focus: { x: 0.8, y: 0.3 } },
    ], { ...DEFAULT_QUIZ, intro: false, sounds: {} });
    expect(DEFAULT_QUIZ.hide).toBe('zoom');
    const clip = r.project.tracks.flatMap((t) => t.clips).find((x) => x.mediaId === 'P1')!;
    const reveal = before + 1 + DEFAULT_QUIZ.thinkSeconds - clip.start; // clip-local
    const side = 1 / DEFAULT_QUIZ.zoom;
    // While thinking: cropped in on the spot, in a round window, no blur.
    const mid = reveal / 2;
    expect(valueAt(clip, 'crop.left', mid)).toBeCloseTo(0.8 - side / 2);
    expect(valueAt(clip, 'crop.top', mid)).toBeCloseTo(0.3 - side / 2);
    expect(1 - valueAt(clip, 'crop.left', mid) - valueAt(clip, 'crop.right', mid)).toBeCloseTo(side);
    expect(clip.masks?.[0].type).toBe('ellipse');
    expect(maskValue(clip.masks![0], 'w', mid)).toBeCloseTo(1);
    const blur = clip.effects.find((e) => e.type === 'blur')!;
    expect(valueAt(clip, `fx.${blur.id}.radius`, mid)).toBe(0);
    expect(valueAt(clip, `fx.${blur.id}.radius`, reveal + 0.27)).toBeGreaterThan(10); // blur mid zoom-out
    // After the reveal: whole picture at its normal size, window opened past the corners, blur gone.
    const after = reveal + 1;
    for (const e of ['left', 'top', 'right', 'bottom']) expect(valueAt(clip, `crop.${e}`, after)).toBeCloseTo(0);
    expect(valueAt(clip, 'scale', after)).toBeCloseTo(pictureScale(r.project, pic('P1'), 1080 * 0.5));
    expect(maskValue(clip.masks![0], 'w', after)).toBeGreaterThan(2);
    expect(valueAt(clip, `fx.${blur.id}.radius`, after)).toBe(0);
  });
  it('each round can have its own zoom', () => {
    const { p } = sampleProject();
    const r = buildQuiz({ ...p, media: [...p.media, pic('P1'), pic('P2')] }, [
      { picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0, focus: { x: 0.5, y: 0.5 }, zoom: 6 },
      { picture: pic('P2'), answers: ['Aa', 'Bb'], correct: 0, focus: { x: 0.5, y: 0.5 } },
    ], { ...DEFAULT_QUIZ, intro: false, zoom: 2, sounds: {} });
    const all = r.project.tracks.flatMap((t) => t.clips);
    const w = (id: string) => { const c = all.find((x) => x.mediaId === id)!.transform.crop; return 1 - c.left - c.right; };
    expect(w('P1')).toBeCloseTo(1 / 6);
    expect(w('P2')).toBeCloseTo(1 / 2); // falls back to the quiz-wide zoom
  });
  it('the right answer\'s white button is gone once the green one has popped over it', () => {
    const { p } = sampleProject();
    const before = projectDuration(p);
    const r = buildQuiz({ ...p, media: [...p.media, pic('P1')] }, [{ picture: pic('P1'), answers: ['Aa', 'Bb', 'Cc', 'Dd'], correct: 2 }], { ...DEFAULT_QUIZ, intro: false, sounds: {} });
    const all = r.project.tracks.flatMap((t) => t.clips);
    const reveal = before + 1 + DEFAULT_QUIZ.thinkSeconds;
    const white = all.filter((c) => c.text?.backgroundFull && c.text.background === '#ffffff');
    const green = all.find((c) => c.text?.background === '#3ddc84')!;
    const rightWhite = white.find((c) => c.text!.content.includes('Cc'))!;
    expect(rightWhite.start + rightWhite.duration).toBeCloseTo(reveal + 0.2);
    expect(green.start).toBeCloseTo(reveal);
    // The other answers stay to the end of the round.
    for (const c of white.filter((x) => x !== rightWhite)) expect(c.start + c.duration).toBeCloseTo(r.end);
  });
  it('answer size and layout: bigger buttons stay inside the frame, between the picture and the countdown', () => {
    for (const layout of ['grid', 'list'] as const) {
      for (const size of [0.7, 1, 1.3, 1.6]) {
        const slots = answerSlots(4, size, layout);
        const h = 0.05 * answerScale(4, size, layout);
        for (const sl of slots) {
          const outer = sl.boxWidth + 0.05 * answerScale(4, size, layout);
          expect(Math.abs(sl.x) + outer / 2, `${layout} ${size}`).toBeLessThanOrEqual(0.49);
          expect(sl.y - h / 2, `${layout} ${size} top`).toBeGreaterThan(0.15); // below the picture ring
          expect(sl.y + h / 2, `${layout} ${size} bottom`).toBeLessThan(0.44); // above the countdown bar
        }
        // Buttons don't overlap each other.
        for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
          const a = slots[i], b = slots[j];
          const apartX = Math.abs(a.x - b.x) >= (a.boxWidth + b.boxWidth) / 2 + 0.05 * answerScale(4, size, layout) + 0.02 - 1e-9;
          const apartY = Math.abs(a.y - b.y) >= h * 0.95;
          expect(apartX || apartY, `${layout} ${size} ${i}/${j}`).toBe(true);
        }
      }
    }
    // Normal size keeps the familiar layout.
    expect(answerSlots(4, 1, 'grid')[0].x).toBeCloseTo(-0.235);
    expect(answerSlots(4, 1, 'grid')[0].boxWidth).toBeCloseTo(0.36);
    // Long answers get a little smaller so they stay on one line; short ones keep the chosen size.
    expect(fitAnswerScale(['A) Sparkit', 'B) Moltor'], 1.5, 'grid')).toBe(1.5);
    expect(fitAnswerScale(['A) Supercalifragilistic', 'B) Moltor'], 1.5, 'grid')).toBeLessThan(1.5);
    // Bigger text really is bigger.
    const { p } = sampleProject();
    const big = buildQuiz({ ...p, media: [...p.media, pic('P1')] }, [{ picture: pic('P1'), answers: ['Aa', 'Bb'], correct: 0 }], { ...DEFAULT_QUIZ, intro: false, answerSize: 1.5, sounds: {} });
    const btn = big.project.tracks.flatMap((t) => t.clips).find((c) => c.text?.backgroundFull)!;
    expect(btn.text!.fontSize).toBe(Math.round(1080 * 0.04 * 1.5));
  });
});
