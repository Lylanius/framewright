import { describe, expect, it } from 'vitest';
import { createProject } from '../../src/core/defaults';
import { buildThumbnail, THUMB_H, THUMB_LABELS, THUMB_W, thumbRoundsText, DEFAULT_QUIZ } from '../../src/core/quiz';
import type { MediaItem } from '../../src/core/types';

const pic = (i: number): MediaItem => ({ id: `p${i}`, name: `p${i}`, kind: 'image', mimeType: 'image/png', size: 0, duration: 0, width: 475, height: 475, hasAudio: false, fingerprint: `p${i}`, importedAt: 0 });
const clips = (p: ReturnType<typeof buildThumbnail>) => p.tracks.flatMap((t) => t.clips);

describe('16:9 thumbnail', () => {
  const base = createProject('t', { width: 1080, height: 1920, fps: 30, background: '#000', sampleRate: 48000 });
  const t = buildThumbnail(base, [0, 1, 2, 3].map(pic), { ...DEFAULT_QUIZ, kind: 'fake' }, 30);

  it('is 1920 × 1080 whatever the project size', () => {
    expect([t.settings.width, t.settings.height]).toEqual([THUMB_W, THUMB_H]);
    expect([THUMB_W, THUMB_H]).toEqual([1920, 1080]);
  });
  it('says how many rounds, and the quiz type in a green pill', () => {
    const texts = clips(t).filter((c) => c.text).map((c) => c.text!);
    expect(texts.find((x) => x.content === '30 ROUNDS')?.color).toBe(DEFAULT_QUIZ.accent);
    const pill = texts.find((x) => x.content === 'REAL VS FAKE')!;
    expect(pill.background).toBe('#00E676');
  });
  it('puts the 2×2 grid on the right with neutral cards (no glow, no dimming, no answer)', () => {
    const cards = clips(t).filter((c) => c.name.startsWith('Card'));
    expect(cards).toHaveLength(4);
    for (const c of cards) { expect(c.transform.x).toBeGreaterThan(0); expect(c.shape?.glow ?? 0).toBe(0); expect(c.keyframes ?? {}).toEqual({}); }
    for (const c of clips(t).filter((x) => x.name.startsWith('Picture'))) { expect(c.transform.x).toBeGreaterThan(0); expect(c.keyframes ?? {}).toEqual({}); }
    expect(clips(t).filter((c) => c.text?.content && 'ABCD'.includes(c.text.content)).map((c) => c.text!.content).sort()).toEqual(['A', 'B', 'C', 'D']);
    const left = clips(t).filter((c) => c.name === 'Rounds' || c.name === 'Quiz type');
    for (const c of left) expect(c.transform.x).toBeLessThan(0);
  });
  it('uses the quiz background colour', () => {
    expect(clips(t).some((c) => c.shape?.fill === DEFAULT_QUIZ.bgColour)).toBe(true);
  });
  it('labels each quiz type', () => {
    expect(THUMB_LABELS.odd).toBe('ODD ONE OUT');
    expect(THUMB_LABELS.shiny).toBe('REAL VS FAKE');
    expect(THUMB_LABELS.fake).toBe('REAL VS FAKE');
  });
  it('counts rounds (singular for one, at least one)', () => {
    expect(thumbRoundsText(1)).toBe('1 ROUND');
    expect(thumbRoundsText(30)).toBe('30 ROUNDS');
    expect(thumbRoundsText(0)).toBe('1 ROUND');
    expect(thumbRoundsText(150)).toBe('150 ROUNDS');
  });
});
