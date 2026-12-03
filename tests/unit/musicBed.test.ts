import { describe, expect, it } from 'vitest';
import { createProject } from '../../src/core/defaults';
import { MUSIC, musicFileName, buildMusicClips } from '../../src/core/music';
import { buildQuiz, DEFAULT_QUIZ, type QuizOptions, type QuizRound } from '../../src/core/quiz';
import { clipGain } from '../../src/engine/audio';
import { maxClipDuration } from '../../src/core/timeline';
import type { MediaItem } from '../../src/core/types';

const audio = (id: string, name: string, duration: number): MediaItem => ({ id, name, kind: 'audio', mimeType: 'audio/wav', size: 0, duration, hasAudio: true, fingerprint: id, importedAt: 0 });
const pic = (i: number): MediaItem => ({ id: `p${i}`, name: `p${i}`, kind: 'image', mimeType: 'image/png', size: 0, duration: 0, width: 400, height: 400, hasAudio: false, fingerprint: `p${i}`, importedAt: 0 });
const proj = () => createProject('t', { width: 1080, height: 1920, fps: 30, background: '#000', sampleRate: 48000 });

describe('putting music on the timeline', () => {
  const retro = audio('m', musicFileName(MUSIC[0]), 13.714);
  it('a short tune becomes one looping clip over the whole video, at 18%, fading out over 0.8 s', () => {
    const [c, ...rest] = buildMusicClips(retro, 2, 100, 0.18, []);
    expect(rest).toHaveLength(0);
    expect(c).toMatchObject({ name: 'Background music', start: 2, duration: 100, loop: true, volume: 0.18, fadeOut: 0.8 });
    expect(c.keyframes.volume).toBeUndefined(); // nothing to duck for
    expect(maxClipDuration({ ...proj(), media: [retro] }, c)).toBe(Infinity); // can be stretched as far as you like
  });
  it('fades out over the last 0.8 s: full volume before, silent at the very end', () => {
    const [c] = buildMusicClips(retro, 0, 40, 0.18, []);
    expect(clipGain(c, 30)).toBeCloseTo(0.18, 5);
    expect(clipGain(c, 39.6)).toBeCloseTo(0.09, 3);
    expect(clipGain(c, 40)).toBeCloseTo(0, 5);
  });
  it('a very short video still gets a fade that fits', () => {
    const [c] = buildMusicClips(retro, 0, 1, 0.18, []);
    expect(c.fadeOut).toBeCloseTo(0.5, 5);
  });
  it('dips to 4% under each cry and glides back, using the clip’s own volume curve', () => {
    const [c] = buildMusicClips(retro, 10, 60, 0.18, [[15, 16.2], [40, 41.2]]);
    const at = (abs: number) => clipGain(c, abs - 10);
    expect(at(12)).toBeCloseTo(0.18, 5);
    expect(at(15.6)).toBeCloseTo(0.04, 5);
    expect(at(14.95)).toBeGreaterThan(0.04); expect(at(14.95)).toBeLessThan(0.18); // already on its way down
    expect(at(16.45)).toBeGreaterThan(0.04); expect(at(16.45)).toBeLessThan(0.18); // on its way back up
    expect(at(20)).toBeCloseTo(0.18, 5);
    expect(at(40.6)).toBeCloseTo(0.04, 5);
    expect(at(50)).toBeCloseTo(0.18, 5);
  });
  it('a song longer than the video is just played (trimmed), not looped', () => {
    const [c, ...rest] = buildMusicClips(audio('s', 'song.mp3', 200), 0, 60, 0.18, []);
    expect(rest).toHaveLength(0);
    expect(c.loop).toBeUndefined();
    expect(c.duration).toBe(60);
  });
  it('a long song shorter than the video is laid end to end (no giant decode), with the fade only on the last piece', () => {
    const clips = buildMusicClips(audio('s', 'song.mp3', 150), 5, 400, 0.18, [[160, 161.2]]);
    expect(clips.map((c) => [c.start, c.duration])).toEqual([[5, 150], [155, 150], [305, 100]]);
    expect(clips.every((c) => !c.loop)).toBe(true);
    expect(clips.map((c) => c.fadeOut)).toEqual([0, 0, 0.8]);
    // The dip lands in the piece that is playing at that moment.
    expect(clips[1].keyframes.volume).toBeTruthy();
    expect(clips[0].keyframes.volume).toBeUndefined();
    expect(clipGain(clips[1], 160.5 - 155)).toBeCloseTo(0.04, 5);
  });
});

describe('the quiz builder adds the music', () => {
  const rs: QuizRound[] = [0, 1].map((i) => ({ picture: pic(i * 4), answers: [], correct: 0, variants: [0, 1, 2, 3].map((k) => pic(i * 4 + k)), audio: audio(`cry${i}`, 'cry.ogg', 1.2) }));
  const base = { ...proj(), media: rs.flatMap((r) => r.variants!) };
  const build = (o: Partial<QuizOptions>) => buildQuiz(base, rs, { ...DEFAULT_QUIZ, intro: true, kind: 'cry', sounds: o.sounds ?? {}, ...o }).project;
  const music = audio('m', musicFileName(MUSIC[1]), 15);
  it('adds nothing when music is off (the default)', () => {
    expect(build({}).tracks.some((t) => t.name === 'Background music')).toBe(false);
    expect(build({ music: 'none', sounds: { music } }).tracks.some((t) => t.name === 'Background music')).toBe(false);
  });
  it('adds one music track over the whole quiz and ducks it under every cry', () => {
    const p = build({ music: 'arcade', musicVolume: 0.18, sounds: { music } });
    const track = p.tracks.find((t) => t.name === 'Background music')!;
    expect(track.kind).toBe('audio');
    expect(track.clips).toHaveLength(1);
    const c = track.clips[0];
    const cries = p.tracks.find((t) => t.name === 'Pokémon cries')!.clips;
    expect(cries).toHaveLength(4);
    expect(c.loop).toBe(true);
    for (const cry of cries) expect(clipGain(c, cry.start - c.start + 0.4)).toBeCloseTo(0.04, 5);
    // ends with the video
    const end = Math.max(...p.tracks.flatMap((t) => t.clips.map((x) => x.start + x.duration)));
    expect(c.start + c.duration).toBeCloseTo(end, 5);
  });
  it('uses the chosen volume', () => {
    const c = build({ music: 'arcade', musicVolume: 0.5, sounds: { music } }).tracks.find((t) => t.name === 'Background music')!.clips[0];
    expect(c.volume).toBe(0.5);
  });
});
