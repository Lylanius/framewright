import { describe, expect, it, vi } from 'vitest';
import { createProject } from '../../src/core/defaults';
import { valueAt } from '../../src/core/keyframes';
import {
  buildPauseChallenge, buildSequence, chooseTargetSlots, circleXAtFrame, DEFAULT_PAUSE,
  hookMarkup, pauseLayout, planPause, seededSample, type PauseItem, type PauseOptions,
} from '../../src/core/pauseChallenge';
import { projectDuration } from '../../src/core/timeline';
import type { MediaItem } from '../../src/core/types';
import { fetchTcgCardFile, fetchTcgCards, fetchTcgSets, tcgCardImageUrl, TcgError } from '../../src/ui/tcgdex';

const media = (id: string, width = 600, height = 825): MediaItem => ({
  id, name: `${id}.png`, kind: 'image', mimeType: 'image/png', size: 1000, duration: 0,
  width, height, hasAudio: false, fingerprint: `fp_${id}`, importedAt: 0,
});
const items = (n: number): PauseItem[] =>
  Array.from({ length: n }, (_, i) => ({ media: media(`card${i}`), label: `Card ${i}` }));
const project = () => createProject('Pause test', { width: 1080, height: 1920, fps: 30, background: '#000', sampleRate: 48000 });
const options = (patch: Partial<PauseOptions> = {}): PauseOptions => ({ ...DEFAULT_PAUSE, sounds: {}, ...patch });

describe('pause challenge planning', () => {
  it('rapid: 6s at 30fps is 60 slots of 3 frames, target exactly 5 times, never first or last', () => {
    const plan = planPause(30, 30, 4, options());
    expect(plan.totalFrames).toBe(180);
    expect(plan.duration).toBe(6);
    expect(plan.sequence).toHaveLength(60);
    expect(plan.targetSlots).toHaveLength(5);
    expect(plan.targetSlots.every((s) => s > 0 && s < 59)).toBe(true);
    expect(plan.targetTimes).toEqual(plan.targetSlots.map((s) => (s * 3) / 30));
  });

  it('seeded order is reproducible and changes with the seed', () => {
    const a = buildSequence(20, 3, 60, 5, 'gengar');
    const b = buildSequence(20, 3, 60, 5, 'gengar');
    const c = buildSequence(20, 3, 60, 5, 'charizard');
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('no non-target picture repeats back-to-back when the pool allows', () => {
    for (const seed of ['a', 'b', 'c', 'gengar', '42']) {
      const seq = buildSequence(8, 2, 90, 7, seed);
      for (let i = 1; i < seq.length; i++) {
        if (seq[i] !== 2) expect(seq[i]).not.toBe(seq[i - 1]);
      }
      expect(seq.filter((x) => x === 2)).toHaveLength(7);
    }
  });

  it('target slots are spread out with a gap between appearances', () => {
    const slots = chooseTargetSlots(60, 5, 'gengar');
    expect(slots).toHaveLength(5);
    for (let i = 1; i < slots.length; i++) expect(slots[i] - slots[i - 1]).toBeGreaterThanOrEqual(2);
  });

  it('whole-set sample always includes the target and is seeded', () => {
    const cards = Array.from({ length: 62 }, (_, i) => i);
    const a = seededSample(cards, 4, 30, 'gengar');
    const b = seededSample(cards, 4, 30, 'gengar');
    expect(a).toEqual(b);
    expect(a).toHaveLength(30);
    expect(a).toContain(4);
  });

  it('circle: passes centre on exact frames and the target is centred briefly', () => {
    const plan = planPause(30, 30, 4, options({ mode: 'circle' }));
    expect(plan.totalFrames).toBe(180);
    expect(plan.stepFrames).toBe(9);
    expect(plan.slotFrames[0]).toBe(5);
    expect(plan.slotFrames.every((f, i) => i === 0 || f - plan.slotFrames[i - 1] === 9)).toBe(true);
    expect(plan.targetSlots).toHaveLength(5);
    // Geometry: centred on the pass frame, one spacing away a pass earlier/later.
    const layout = pauseLayout(1080, 1920, 'circle', 1);
    const centre = plan.slotFrames[plan.targetSlots[0]];
    expect(circleXAtFrame(centre, centre, layout.spacing, plan.stepFrames, 1080)).toBe(0);
    expect(circleXAtFrame(centre, centre - plan.stepFrames, layout.spacing, plan.stepFrames, 1080))
      .toBeCloseTo(layout.spacing / 1080, 10);
    expect(circleXAtFrame(centre, centre + 1, layout.spacing, plan.stepFrames, 1080))
      .toBeCloseTo(-layout.spacing / plan.stepFrames / 1080, 10);
  });

  it('hook markup colours the second line only', () => {
    expect(hookMarkup('PAUSE ON\nGENGAR!', '#ffd23f')).toBe('PAUSE ON\n{#ffd23f|GENGAR!}');
    expect(hookMarkup('STOP IN THE RED CIRCLE!', '#ffd23f')).toBe('STOP IN THE RED CIRCLE!');
  });
});

describe('building pause challenge clips', () => {
  it('rapid: one gapless picture track, exact duration, hook/CTA/watermark throughout', () => {
    const tick = { ...media('tick'), kind: 'audio' as const, mimeType: 'audio/wav', duration: 0.12, hasAudio: true };
    const pop = { ...media('pop'), kind: 'audio' as const, mimeType: 'audio/wav', duration: 0.15, hasAudio: true };
    const { project: p, start, end, plan } = buildPauseChallenge(project(), items(12), 4, options({ sounds: { tick, pop } }));
    expect(start).toBe(0);
    expect(end).toBe(6);
    expect(projectDuration(p)).toBeCloseTo(6, 9);

    const picture = p.tracks.find((t) => t.name === 'Pause picture')!;
    expect(picture.clips).toHaveLength(60);
    picture.clips.forEach((clip, i) => {
      expect(clip.start).toBeCloseTo(i * 0.1, 9);
      expect(clip.duration).toBeCloseTo(0.1, 9);
      expect(clip.mediaId).toBe(`card${plan.sequence[i]}`);
    });
    expect(picture.clips.filter((c) => c.name.startsWith('Target'))).toHaveLength(5);

    for (const name of ['Pause hook', 'Pause call to action', 'Pause watermark', 'Pause background']) {
      const track = p.tracks.find((t) => t.name === name) ?? p.tracks.find((t) => t.clips.some((c) => c.name === name));
      expect(track, name).toBeTruthy();
      const clip = track!.clips.find((c) => c.name === name) ?? track!.clips[0];
      expect(clip.start).toBe(0);
      expect(clip.duration).toBeCloseTo(6, 9);
    }
    expect(p.tracks.find((t) => t.name === 'Pause target glow')!.clips).toHaveLength(5);
    // Ticks every third slot and a pop per target: useful, not a pile-up.
    expect(p.tracks.find((t) => t.name === 'Pause ticks')!.clips).toHaveLength(20);
    expect(p.tracks.find((t) => t.name === 'Pause target pops')!.clips).toHaveLength(5);
  });

  it('circle: conveyor keyframes put the target exactly in the ring on its frames', () => {
    const { project: p, end, plan } = buildPauseChallenge(project(), items(12), 4, options({ mode: 'circle', hook: 'STOP IN\nTHE RED CIRCLE!' }));
    expect(end).toBe(6);
    expect(projectDuration(p)).toBeCloseTo(6, 9);

    const ring = p.tracks.find((t) => t.name === 'Pause red circle')!.clips[0];
    expect(ring.shape?.type).toBe('ellipse');
    expect(ring.shape?.stroke).toBe('#ff2d2d');
    expect(ring.duration).toBeCloseTo(6, 9);

    const conveyor = p.tracks.filter((t) => t.name.startsWith('Pause conveyor'));
    expect(conveyor).toHaveLength(4);
    const clips = conveyor.flatMap((t) => t.clips);
    expect(clips).toHaveLength(plan.sequence.length);
    // No track overlaps itself, and every clip stays inside the challenge.
    for (const track of conveyor) {
      const sorted = track.clips.slice().sort((a, b) => a.start - b.start);
      sorted.forEach((clip, i) => {
        expect(clip.start).toBeGreaterThanOrEqual(0);
        expect(clip.start + clip.duration).toBeLessThanOrEqual(6 + 1e-9);
        if (i) expect(clip.start).toBeGreaterThanOrEqual(sorted[i - 1].start + sorted[i - 1].duration - 1e-9);
      });
    }
    // Each target clip is at x=0 (frame centre) on its pass frame.
    const targets = clips.filter((c) => c.name.startsWith('Target'));
    expect(targets).toHaveLength(5);
    for (const clip of targets) {
      const centreTime = plan.targetTimes.find((t) => t >= clip.start && t <= clip.start + clip.duration)!;
      expect(valueAt(clip, 'x', centreTime - clip.start)).toBeCloseTo(0, 9);
      // One frame either side it has already moved on: alignment is brief.
      expect(Math.abs(valueAt(clip, 'x', centreTime - clip.start + 1 / 30))).toBeGreaterThan(0.05);
    }
  });

  it('appends after existing content and rejects a one-picture pool', () => {
    const base = project();
    const first = buildPauseChallenge(base, items(6), 1, options({ durationSeconds: 3 }));
    const second = buildPauseChallenge(first.project, items(6), 2, options({ durationSeconds: 3, seed: 'again' }));
    expect(second.start).toBeCloseTo(first.end, 9);
    expect(() => buildPauseChallenge(base, items(1), 0, options())).toThrow(/at least one other/);
  });
});

describe('TCGdex client', () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

  it('parses sets and cards, skipping cards without pictures', async () => {
    const fetchFn = vi.fn(async (url: string) => url.endsWith('/sets')
      ? json([{ id: 'base3', name: 'Fossil', cardCount: { total: 62 } }, { nope: true }])
      : json({ cards: [
          { id: 'base3-5', localId: '5', name: 'Gengar', image: 'https://assets.tcgdex.net/en/base/base3/5' },
          { id: 'base3-99', localId: '99', name: 'No picture' },
        ] })) as unknown as typeof fetch;
    await expect(fetchTcgSets(fetchFn)).resolves.toEqual([{ id: 'base3', name: 'Fossil', cardCount: 62 }]);
    const cards = await fetchTcgCards('base3', fetchFn);
    expect(cards).toHaveLength(1);
    expect(tcgCardImageUrl(cards[0], 'high')).toBe('https://assets.tcgdex.net/en/base/base3/5/high.png');
    expect(tcgCardImageUrl(cards[0], 'low')).toBe('https://assets.tcgdex.net/en/base/base3/5/low.webp');
  });

  it('downloads a card front as a named local file and reports failures plainly', async () => {
    const card = { id: 'base3-5', localId: '5', name: 'Gengar', image: 'https://assets.tcgdex.net/en/base/base3/5' };
    const ok = vi.fn(async () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch;
    const file = await fetchTcgCardFile(card, 'Fossil', ok);
    expect(file.name).toBe('Fossil 5 Gengar.png');
    const down = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    await expect(fetchTcgSets(down)).rejects.toBeInstanceOf(TcgError);
    await expect(fetchTcgCardFile(card, 'Fossil', down)).rejects.toThrow(/own pictures|online/);
  });
});
