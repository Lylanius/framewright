import { describe, expect, it } from 'vitest';
import { duckKeyframes, isSeamlessLoop, MUSIC, musicFile, musicFileName } from '../../src/core/music';

const RATE = 44100;
const stats = (b: Float32Array) => {
  let peak = 0, sum = 0, maxStep = 0;
  for (let i = 0; i < b.length; i++) { peak = Math.max(peak, Math.abs(b[i])); sum += b[i] * b[i]; if (i) maxStep = Math.max(maxStep, Math.abs(b[i] - b[i - 1])); }
  return { peak, rms: Math.sqrt(sum / b.length), maxStep, seam: Math.abs(b[0] - b[b.length - 1]) };
};

describe('built-in background music', () => {
  for (const def of MUSIC) {
    describe(def.name, () => {
      const buf = def.make(RATE);
      const s = stats(buf);
      it('is exactly the right number of bars long', () => {
        expect(buf.length).toBe(Math.round(def.bars * 4 * (60 / def.bpm) * RATE));
      });
      it('is clean: no silence, no clipping, no NaN', () => {
        expect(buf.every((v) => Number.isFinite(v))).toBe(true);
        expect(s.peak).toBeLessThanOrEqual(0.9001);
        expect(s.rms).toBeGreaterThan(0.05);
      });
      it('has no click where the end meets the start', () => {
        // The jump across the seam is no bigger than the sharpest note-start already inside the tune.
        expect(s.seam).toBeLessThanOrEqual(s.maxStep + 1e-9);
      });
      it('keeps playing right up to the end (no gap before the loop restarts)', () => {
        const q = buf.length >> 2;
        const rms = (a: number, b: number) => { let t = 0; for (let i = a; i < b; i++) t += buf[i] * buf[i]; return Math.sqrt(t / (b - a)); };
        expect(rms(buf.length - 4000, buf.length)).toBeGreaterThan(0.2 * rms(q, 2 * q));
      });
      it('is the same every time', () => {
        expect(def.make(RATE).slice(1000, 1100)).toEqual(buf.slice(1000, 1100));
      });
      it('makes a named WAV file the editor can import', async () => {
        const f = musicFile(def);
        expect(f.name).toBe(musicFileName(def));
        expect(f.type).toBe('audio/wav');
        expect(f.size).toBe(44 + buf.length * 2);
        expect(isSeamlessLoop(f.name)).toBe(true);
      });
    });
  }
  it('sit at a similar loudness, so changing tune never changes the volume much', () => {
    const rms = MUSIC.map((d) => stats(d.make(RATE)).rms);
    expect(Math.max(...rms) / Math.min(...rms)).toBeLessThan(1.8);
  });
  it('treats uploaded files as not seamless', () => {
    expect(isSeamlessLoop('my song.mp3')).toBe(false);
  });
});

describe('duckKeyframes', () => {
  it('has no keys (so the volume stays put) when nothing needs ducking', () => {
    expect(duckKeyframes(0.18, 0.04, [], 60)).toEqual([]);
  });
  it('dips to the duck level while a sound plays, then glides back', () => {
    const k = duckKeyframes(0.18, 0.04, [[5, 6.2]], 60);
    expect(k.map((x) => [x.t.toFixed(2), x.v])).toEqual([['4.88', 0.18], ['5.00', 0.04], ['6.20', 0.04], ['6.70', 0.18]]);
  });
  it('shares one dip between sounds that are close together', () => {
    const k = duckKeyframes(0.18, 0.04, [[5, 6], [6.3, 7]], 60);
    expect(k.filter((x) => x.v === 0.04)).toHaveLength(2); // one dip: its start and its end
    expect(k[k.length - 1].t).toBeCloseTo(7.5, 5);
  });
  it('keeps separate dips for sounds that are far apart, and times only ever go forward', () => {
    const k = duckKeyframes(0.18, 0.04, [[5, 6], [20, 21], [40, 41]], 60);
    expect(k).toHaveLength(12);
    for (let i = 1; i < k.length; i++) expect(k[i].t).toBeGreaterThan(k[i - 1].t);
  });
  it('copes with a sound right at the start', () => {
    const k = duckKeyframes(0.18, 0.04, [[0, 1]], 60);
    expect(k[0]).toMatchObject({ t: 0, v: 0.04 });
    for (let i = 1; i < k.length; i++) expect(k[i].t).toBeGreaterThan(k[i - 1].t);
  });
});
