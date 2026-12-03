import { describe, expect, it } from 'vitest';
import { createProject } from '../../src/core/defaults';
import { buildQuiz, DEFAULT_QUIZ, type QuizOptions, type QuizRound } from '../../src/core/quiz';
import type { MediaItem } from '../../src/core/types';

const pic = (i: number): MediaItem => ({ id: `p${i}`, name: `p${i}`, kind: 'image', mimeType: 'image/png', size: 0, duration: 0, width: 400, height: 400, hasAudio: false, fingerprint: `p${i}`, importedAt: 0 });
const cry: MediaItem = { id: 'cry', name: 'cry.ogg', kind: 'audio', mimeType: 'audio/ogg', size: 0, duration: 1.2, hasAudio: true, fingerprint: 'cry', importedAt: 0 };
const proj = (w = 1080, h = 1920) => createProject('t', { width: w, height: h, fps: 30, background: '#000', sampleRate: 48000 });
const opts = (o: Partial<QuizOptions> = {}): QuizOptions => ({ ...DEFAULT_QUIZ, intro: false, sounds: {}, ...o });
const rounds = (n: number, kind: 'odd' | 'guess' = 'odd'): QuizRound[] => Array.from({ length: n }, (_, i) => {
  const v = [0, 1, 2, 3].map((k) => pic(i * 4 + k));
  return kind === 'guess' ? { picture: v[0], answers: ['A', 'B'], correct: 0 } : { picture: v[0], answers: [], correct: 0, variants: v };
});
const clipsOf = (p: ReturnType<typeof buildQuiz>['project']) => p.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t.name })));
const build = (n: number, o: Partial<QuizOptions> = {}, kind: 'odd' | 'guess' = 'odd', w = 1080, h = 1920) => {
  const rs = rounds(n, kind);
  const base = proj(w, h);
  return buildQuiz({ ...base, media: rs.flatMap((r) => r.variants ?? [r.picture]) }, rs, opts({ kind, ...o })).project;
};

describe('milestone badges', () => {
  it('long quizzes get HALFWAY! on the middle round and FINAL ROUND! on the last — and short ones none', () => {
    const c = clipsOf(build(10));
    const mile = c.filter((x) => x.track === 'Milestone badge');
    expect(mile.map((x) => x.text!.content)).toEqual(['HALFWAY!', 'FINAL ROUND!']);
    expect(mile[0].start).toBeCloseTo(4 * 9 + 0.15, 1); // round 5
    expect(mile[1].start).toBeCloseTo(9 * 9 + 0.15, 1); // round 10
    expect(mile.every((x) => x.transform.x > 0)).toBe(true); // to the right of the counter
    expect(clipsOf(build(9)).some((x) => x.track === 'Milestone badge')).toBe(false);
  });
  it('works for Who’s that? too', () => {
    expect(clipsOf(build(12, {}, 'guess')).filter((x) => x.track === 'Milestone badge').map((x) => x.text!.content)).toEqual(['HALFWAY!', 'FINAL ROUND!']);
  });
});

describe('difficulty ramp', () => {
  it('thinks 6 s / 5 s / 4 s across the thirds with tier labels beside the counter', () => {
    const p = build(15, { ramp: true });
    const tiers = clipsOf(p).filter((x) => x.track === 'Tier badge');
    expect(tiers.map((x) => x.text!.content)).toEqual([...Array(5).fill('EASY'), ...Array(5).fill('MEDIUM'), ...Array(5).fill('HARD')]);
    expect(tiers.every((x) => x.transform.x < 0)).toBe(true);
    expect(p.quiz!.roundLengths).toEqual([...Array(5).fill(10), ...Array(5).fill(9), ...Array(5).fill(8)]);
    // The countdown of the last round lasts 4 s.
    const cds = clipsOf(p).filter((x) => x.shape?.type === 'countdown');
    expect(cds[0].duration).toBe(6);
    expect(cds.at(-1)!.duration).toBe(4);
  });
  it('does nothing below 15 rounds or when switched off', () => {
    expect(clipsOf(build(14, { ramp: true })).some((x) => x.track === 'Tier badge')).toBe(false);
    expect(clipsOf(build(15, { ramp: false })).some((x) => x.track === 'Tier badge')).toBe(false);
  });
});

describe('end card and watermark', () => {
  it('adds a 5 s end card after the last round, on the same background', () => {
    const off = build(2), on = build(2, { endScreen: true });
    const endAt = on.quiz!.roundStarts[1] + on.quiz!.roundLengths[1];
    const card = clipsOf(on).filter((x) => x.track.startsWith('End card'));
    expect(card.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...card.map((x) => x.start + x.duration))).toBeCloseTo(endAt + 5);
    expect(clipsOf(off).some((x) => x.track.startsWith('End card'))).toBe(false);
    const bg = (p: typeof on) => clipsOf(p).find((x) => x.shape?.fill === DEFAULT_QUIZ.bgColour && x.duration > 10)!;
    expect(bg(on).duration).toBeCloseTo(bg(off).duration + 5);
  });
  it('leaves the sides free on wide videos', () => {
    const wide = build(1, { endScreen: true }, 'odd', 1920, 1080);
    const panel = clipsOf(wide).find((x) => x.name === 'End card' && x.shape)!;
    expect(panel.shape!.width / 1920).toBeLessThanOrEqual(0.4);
  });
  it('credits the channel at 35% on every frame, near the bottom, and can be switched off', () => {
    const p = build(2, { endScreen: true });
    const w = clipsOf(p).find((x) => x.name === 'Channel watermark')!;
    expect(w.text!.content).toBe('@WhoDatMon');
    expect(w.transform.opacity).toBe(0.35);
    expect(w.start).toBe(0);
    expect(w.duration).toBeCloseTo(p.quiz!.roundStarts[1] + p.quiz!.roundLengths[1] + 5);
    expect(w.transform.y).toBeGreaterThan(0.45);
    expect(clipsOf(build(2, { watermark: '  ' })).some((x) => x.name === 'Channel watermark')).toBe(false);
  });
});

describe('new quiz types', () => {
  it('guess the cry plays the cry near the start and again halfway through the countdown', () => {
    const v = [0, 1, 2, 3].map(pic);
    const base = proj();
    const p = buildQuiz({ ...base, media: [...v, cry] }, [{ picture: v[0], answers: [], correct: 0, variants: v, note: 'Pikachu', audio: cry }], opts({ kind: 'cry' })).project;
    const cries = clipsOf(p).filter((x) => x.track === 'Pokémon cries');
    expect(cries.map((x) => +x.start.toFixed(2))).toEqual([0.45, 3.5]);
    expect(p.tracks.find((t) => t.name === 'Pokémon cries')!.kind).toBe('audio');
    expect(clipsOf(p).find((x) => x.name === 'Reveal note')!.text!.singleLine).toBe(true);
  });
  it('Pokédex quiz shows the quote box above the cards', () => {
    const v = [0, 1, 2, 3].map(pic);
    const p = buildQuiz({ ...proj(), media: v }, [{ picture: v[0], answers: [], correct: 0, variants: v, quote: '_____ loves to nap.', note: 'Eevee' }], opts({ kind: 'dex' })).project;
    const q = clipsOf(p).find((x) => x.track === 'Quote')!;
    const cards = clipsOf(p).filter((x) => x.name.startsWith('Card'));
    expect(q.text!.content).toBe('_____ loves to nap.');
    expect(Math.max(...[q.transform.y]) ).toBeLessThan(Math.min(...cards.map((c) => c.transform.y)));
  });
  it('higher or lower shows both values and the winner in green', () => {
    const v = [0, 1].map(pic);
    const p = buildQuiz({ ...proj(), media: v }, [{ picture: v[0], answers: [], correct: 1, variants: v, question: 'WHO IS HEAVIER?', values: ['45.0 kg', '120.5 kg'] }], opts({ kind: 'hilo', intro: false })).project;
    const vals = clipsOf(p).filter((x) => /^Value/.test(x.name)).sort((a, b) => a.name.localeCompare(b.name));
    expect(vals.map((x) => x.text!.content)).toEqual(['45.0 kg', '120.5 kg']);
    expect(vals[1].text!.background).toBe('#00E676');
    expect(vals.every((x) => x.text!.singleLine)).toBe(true);
    expect(clipsOf(p).find((x) => x.track === 'Quiz title')!.text!.content).toBe('WHO IS HEAVIER?');
    // top-and-bottom on tall videos, side by side on wide ones
    const cards = clipsOf(p).filter((x) => /^Card [AB]$/.test(x.name)).sort((a, b) => a.name.localeCompare(b.name));
    expect(cards[0].transform.x).toBe(cards[1].transform.x);
    const w = buildQuiz({ ...proj(1920, 1080), media: v }, [{ picture: v[0], answers: [], correct: 0, variants: v, values: ['1', '2'] }], opts({ kind: 'hilo' })).project;
    const wc = clipsOf(w).filter((x) => /^Card [AB]$/.test(x.name)).sort((a, b) => a.name.localeCompare(b.name));
    expect(wc[0].transform.y).toBe(wc[1].transform.y);
    expect(wc[0].transform.x).toBeLessThan(wc[1].transform.x);
  });
  it('zoom-out starts ~4.5× in and ends on the whole picture; pixelate sharpens', () => {
    const v = [pic(0)];
    const z = buildQuiz({ ...proj(), media: v }, [{ picture: v[0], answers: [], correct: 0, note: 'Mew' }], opts({ kind: 'zoomout', zoomStyle: 'zoom' })).project;
    const pz = clipsOf(z).find((x) => x.name === 'Zoom out')!;
    expect(1 - pz.transform.crop.left - pz.transform.crop.right).toBeCloseTo(1 / 4.5, 2);
    expect(pz.keyframes['crop.left']!.at(-1)!.v).toBe(0);
    const px = buildQuiz({ ...proj(), media: v }, [{ picture: v[0], answers: [], correct: 0, note: 'Mew' }], opts({ kind: 'zoomout', zoomStyle: 'pixel' })).project;
    const pp = clipsOf(px).find((x) => x.name === 'Pixel reveal')!;
    const key = Object.keys(pp.keyframes).find((k) => k.startsWith('fx.'))!;
    expect(pp.keyframes[key]![0].v).toBeGreaterThan(40);
    expect(pp.keyframes[key]!.at(-1)!.v).toBeLessThanOrEqual(2);
    // from the reveal on, a clean picture (no effect)
    expect(clipsOf(px).find((x) => x.name === 'Clear picture')!.effects).toHaveLength(0);
  });
});
