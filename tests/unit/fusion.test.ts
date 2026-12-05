import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../../src/core/defaults';
import {
  FUSION_MAX, FUSION_RETRIES, fusionKey, fusionName, fusionUrls, parseFusionId, pickFusionPairs,
} from '../../src/core/pokedex';
import { socialCaption } from '../../src/core/pokeExtras';
import {
  buildQuiz, capsWidth, DEFAULT_QUIZ, fusionLayout, fusionPillStyle, fusionTitleSize, FUSION_TITLE, isFusionKind, QUIZ_TITLES, roundLength, THUMB_LABELS,
  type QuizOptions, type QuizRound,
} from '../../src/core/quiz';
import type { Clip, MediaItem } from '../../src/core/types';
import { downloadFusion, fetchAsBlob, fetchFusion, FusionError, helperUrl, loadSprite, WHY, type BlobTry, type SpriteLoaders } from '../../src/ui/fusionFetch';

const pic = (i: number, w = 288, h = 288): MediaItem => ({ id: `p${i}`, name: `p${i}`, kind: 'image', mimeType: 'image/png', size: 0, duration: 0, width: w, height: h, hasAudio: false, fingerprint: `p${i}`, importedAt: 0 });
const proj = (w = 1080, h = 1920) => createProject('t', { width: w, height: h, fps: 30, background: '#000', sampleRate: 48000 });
const opts = (o: Partial<QuizOptions> = {}): QuizOptions => ({ ...DEFAULT_QUIZ, kind: 'fusion', title: FUSION_TITLE, intro: false, sounds: {}, ...o });
const fusionRounds = (n: number): QuizRound[] => Array.from({ length: n }, (_, i) => ({
  picture: pic(i * 3), answers: [], correct: 0, variants: [pic(i * 3 + 1, 475, 475), pic(i * 3 + 2, 475, 475)], note: 'Charizard + Snorlax',
}));
const build = (n = 2, o: Partial<QuizOptions> = {}, w = 1080, h = 1920, rs = fusionRounds(n)) =>
  buildQuiz({ ...proj(w, h), media: rs.flatMap((r) => [r.picture, ...(r.variants ?? [])]) }, rs, opts(o)).project;
const clipsOf = (p: ReturnType<typeof build>) => p.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t.name })));

describe('the kind and its defaults', () => {
  it('is a quiz type with its own title, thumbnail label and caption', () => {
    expect(isFusionKind('fusion')).toBe(true);
    expect(isFusionKind('guess')).toBe(false);
    expect(QUIZ_TITLES.fusion).toBe('GUESS THE FUSION!');
    expect(THUMB_LABELS.fusion).toBe('GUESS THE FUSION');
    expect(socialCaption('fusion', 5)).toMatch(/#PokemonFusion/);
    expect(socialCaption('fusion', 5).match(/#\w+/g)).toHaveLength(5);
  });
});

describe('fusion picture addresses and numbers', () => {
  it('lists the three sources, in order, with the head’s number first', () => {
    expect(fusionUrls(6, 143)).toEqual([
      { via: 'custom', url: 'https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/custom/6.143.png' },
      { via: 'generated', url: 'https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/generated/6.143.png' },
      { via: 'gitlab', url: 'https://gitlab.com/pokemoninfinitefusion/customsprites/-/raw/master/CustomBattlers/6.143.png' },
    ]);
    expect(fusionUrls(143, 6)[0].url).toBe('https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/custom/143.6.png');
    expect(fusionName(6, 143)).toBe('Fusion 6.143.png');
    expect(fusionKey(6, 143)).toBe(6143);
    expect(FUSION_RETRIES).toBe(15);
  });
  it('accepts only whole numbers from 1 to 251', () => {
    expect([parseFusionId('1'), parseFusionId(' #251 '), parseFusionId('252'), parseFusionId('0'), parseFusionId('abc'), parseFusionId('')]).toEqual([1, 251, null, null, null, null]);
  });
});

describe('picking random pairs', () => {
  it('gives the right number of different pairs, all in 1–251, never the same Pokémon twice', () => {
    const pairs = pickFusionPairs(200);
    expect(pairs).toHaveLength(200);
    expect(new Set(pairs.map((p) => fusionKey(p.head, p.body))).size).toBe(200);
    for (const p of pairs) {
      expect(p.head).toBeGreaterThanOrEqual(1); expect(p.head).toBeLessThanOrEqual(FUSION_MAX);
      expect(p.body).toBeGreaterThanOrEqual(1); expect(p.body).toBeLessThanOrEqual(FUSION_MAX);
      expect(p.head).not.toBe(p.body);
    }
  });
  it('covers both generations, and the whole range can come up (first and last number, with extreme random values)', () => {
    expect(pickFusionPairs(1, [], () => 0)).toEqual([{ head: 1, body: 2 }]); // lowest roll: head 1, body 1 → bumped to 2
    expect(pickFusionPairs(1, [], () => 0.999999)).toEqual([{ head: 251, body: 250 }]);
    const many = pickFusionPairs(300);
    expect(many.some((p) => p.head <= 151)).toBe(true);
    expect(many.some((p) => p.head >= 152)).toBe(true);
  });
  it('leaves out pairings already used', () => {
    const rolls = [0, 0, 0.5, 0.5]; // first try repeats the used pair 1+2, the second is new
    let i = 0;
    const got = pickFusionPairs(1, [fusionKey(1, 2)], () => rolls[i++ % rolls.length]);
    expect(got).toHaveLength(1);
    expect(fusionKey(got[0].head, got[0].body)).not.toBe(fusionKey(1, 2));
  });
});

describe('layout', () => {
  const sizes: [number, number][] = [[1080, 1920], [1920, 1080], [1080, 1080], [720, 1280], [1280, 720], [1080, 1350]];
  it.each(sizes)('everything stays inside a %i × %i frame and nothing overlaps', (W, H) => {
    const L = fusionLayout(W, H);
    const px = (fy: number) => H / 2 + fy * H;
    const inside = (cx: number, cy: number, size: number) => {
      expect(cy - size / 2).toBeGreaterThanOrEqual(0); expect(cy + size / 2).toBeLessThanOrEqual(H);
      expect(cx - size / 2).toBeGreaterThanOrEqual(0); expect(cx + size / 2).toBeLessThanOrEqual(W);
    };
    inside(W / 2, px(L.qy), L.box);
    inside(W / 2, px(L.cardY), L.card);
    L.tiles.forEach((t) => inside(W / 2 + t.x * W, px(t.y), L.tile));
    // The reveal stack, top to bottom: counter < card < tiles < pill < bottom edge.
    const counterBottom = H * (0.5 - 0.255) + W * 0.04 * 0.65;
    const cardBottom = px(L.cardY) + L.card / 2, rowTop = px(L.tiles[0].y) - L.tile / 2, rowBottom = px(L.tiles[0].y) + L.tile / 2;
    const pillTop = px(L.pillY) - L.pillFont, pillBottom = px(L.pillY) + L.pillFont;
    expect(px(L.cardY) - L.card / 2).toBeGreaterThan(counterBottom);
    expect(cardBottom).toBeLessThan(rowTop);
    expect(rowBottom).toBeLessThan(pillTop);
    expect(pillBottom).toBeLessThan(H);
    // The card shrinks, the two tiles are side by side and don't touch, with room for the "+" between them.
    expect(L.card).toBeLessThan(L.box);
    expect(L.tiles[0].y).toBe(L.tiles[1].y);
    expect((L.tiles[1].x - L.tiles[0].x) * W).toBeGreaterThan(L.tile * 1.2);
    expect(L.plus.x).toBe(0);
    expect(L.pillMax).toBeLessThanOrEqual(W);
  });
});

describe('the name pill', () => {
  const L = fusionLayout(1080, 1920);
  it('is one line, and the letters shrink for long names so it never goes past the edge', () => {
    const short = fusionPillStyle('Mew + Ho-Oh', L, 1080), long = fusionPillStyle('Typhlosion + Victreebel', L, 1080), huge = fusionPillStyle('Crabominable Crabominable + Crabominable Crabominable', L, 1080);
    for (const s of [short, long, huge]) {
      expect(s.singleLine).toBe(true);
      expect(s.background).toBe('#00E676');
      expect(s.boxWidth! * 1080).toBeLessThanOrEqual(L.pillMax + 1);
      expect(s.fontSize!).toBeLessThanOrEqual(L.pillFont);
    }
    expect(short.fontSize).toBe(L.pillFont); // short names get the biggest letters
    expect(long.fontSize!).toBeLessThanOrEqual(short.fontSize!);
    expect(huge.fontSize!).toBeLessThan(long.fontSize!);
    // The text itself fits inside the pill it is drawn in.
    for (const [txt, s] of [['Mew + Ho-Oh', short], ['Typhlosion + Victreebel', long]] as const) expect(capsWidth(txt.toUpperCase(), s.fontSize!)).toBeLessThan(s.boxWidth! * 1080);
  });
  it('wide titles shrink to one line above the counter', () => {
    expect(fusionTitleSize('GUESS THE FUSION!', 1920, 1080, 188) * capsWidth('GUESS THE FUSION!', 1)).toBeLessThanOrEqual(1920 * 0.86 + 1);
    expect(fusionTitleSize('A\nB', 1920, 1080, 188)).toBeLessThanOrEqual(1080 * 0.11);
  });
});

describe('the video', () => {
  it('has, per round, a card and a crisp fusion sprite, two originals, a plus and a one-line names pill', () => {
    const c = clipsOf(build(2));
    for (const [name, n] of [['Fusion card', 2], ['Fusion', 2], ['Head card', 2], ['Body card', 2], ['Head Pokémon', 2], ['Body Pokémon', 2], ['Plus', 2], ['Names', 2]] as const) {
      expect(c.filter((x) => x.name === name), name).toHaveLength(n);
    }
    expect(c.filter((x) => x.name === 'Fusion').every((x) => x.crisp === true)).toBe(true);
    expect(c.filter((x) => x.name === 'Head Pokémon' || x.name === 'Body Pokémon').every((x) => !x.crisp)).toBe(true); // artwork stays smooth
    expect(c.filter((x) => x.name === 'Names').every((x) => x.text!.content === 'Charizard + Snorlax' && x.text!.singleLine && x.text!.uppercase)).toBe(true);
    expect(c.some((x) => x.track === 'Quiz burst' || x.track === 'Quiz ring')).toBe(false); // no starburst behind it: the card is the star
  });
  it('shows the sprite alone and large during the countdown, then moves and shrinks it as the answer appears', () => {
    const o = opts({ thinkSeconds: 5 });
    const L = fusionLayout(1080, 1920);
    const p = build(1);
    const c = clipsOf(p), s = 0, thinkEnd = s + 1 + o.thinkSeconds;
    const card = c.find((x) => x.name === 'Fusion card')!, sprite = c.find((x) => x.name === 'Fusion')!;
    const at = (clip: Clip, key: 'y' | 'scale', t: number) => {
      const kf = clip.keyframes[key]!, local = t - clip.start;
      let i = 0; while (i < kf.length - 1 && kf[i + 1].t <= local + 1e-9) i++;
      const a = kf[i], b = kf[i + 1];
      if (!b || local >= b.t) return b ? b.v : a.v;
      if (a.ease === 'hold') return a.v;
      return a.v + (b.v - a.v) * ((local - a.t) / (b.t - a.t));
    };
    // During the countdown: centred, full size; nothing of the answer is on screen.
    expect(at(card, 'y', thinkEnd - 1)).toBeCloseTo(L.qy, 5);
    expect(at(sprite, 'y', thinkEnd - 0.2)).toBeCloseTo(L.qy, 5);
    expect(c.filter((x) => ['Head Pokémon', 'Body Pokémon', 'Plus', 'Names'].includes(x.name)).every((x) => x.start >= thinkEnd)).toBe(true);
    // After the move: up, and smaller by the same factor.
    expect(at(card, 'y', thinkEnd + 1)).toBeCloseTo(L.cardY, 5);
    expect(at(sprite, 'y', thinkEnd + 1)).toBeCloseTo(L.cardY, 5);
    expect(at(card, 'scale', thinkEnd + 1)).toBeCloseTo(L.card / L.box, 5);
    expect(at(sprite, 'scale', thinkEnd + 1) / at(sprite, 'scale', thinkEnd - 1)).toBeCloseTo(L.card / L.box, 5);
    // The names come last.
    const names = c.find((x) => x.name === 'Names')!, plus = c.find((x) => x.name === 'Plus')!, head = c.find((x) => x.name === 'Head card')!;
    expect(head.start).toBeLessThan(plus.start); expect(plus.start).toBeLessThan(names.start);
  });
  it('lasts the same as any other round, with the countdown running through the thinking time', () => {
    const p = build(3);
    const cd = clipsOf(p).filter((x) => x.track === 'Quiz countdown');
    expect(cd).toHaveLength(3);
    expect(cd[0].duration).toBeCloseTo(DEFAULT_QUIZ.thinkSeconds, 5);
    expect(Math.max(...clipsOf(p).map((x) => x.start + x.duration))).toBeLessThanOrEqual(3 * roundLength(opts()) + 1e-6);
  });
  it('is fine with only the fused picture (no originals or names yet)', () => {
    const r: QuizRound[] = [{ picture: pic(0), answers: [], correct: 0 }];
    const c = clipsOf(build(1, {}, 1080, 1920, r));
    expect(c.filter((x) => x.name === 'Fusion')).toHaveLength(1);
    expect(c.some((x) => ['Head Pokémon', 'Plus', 'Names'].includes(x.name))).toBe(false);
  });
  it('keeps the music, sound effects and countdown choices working, and works for every frame size', () => {
    for (const [w, h] of [[1080, 1920], [1920, 1080], [1080, 1080]] as const) {
      const p = build(2, { countdown: 'ring', endScreen: true, watermark: '@x', music: 'none' }, w, h);
      expect(clipsOf(p).filter((x) => x.name === 'Fusion')).toHaveLength(2);
      expect(clipsOf(p).some((x) => x.track === 'End card')).toBe(true);
    }
    expect(clipsOf(build(1, { countdown: 'none' })).some((x) => x.track === 'Quiz countdown')).toBe(false);
  });
  it('has no two clips overlapping on a track', () => {
    const p = build(3, { intro: true });
    for (const t of p.tracks) {
      const cs = [...t.clips].sort((a, b) => a.start - b.start);
      for (let i = 1; i < cs.length; i++) expect(cs[i].start, `${t.name}`).toBeGreaterThanOrEqual(cs[i - 1].start + cs[i - 1].duration - 1e-6);
    }
  });
});

describe('fetching a fusion picture', () => {
  const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const pngBlob = () => new Blob([png()], { type: 'image/png' });
  afterEach(() => { vi.unstubAllGlobals(); });
  const urls = (h: number, b: number) => fusionUrls(h, b).map((x) => x.url);

  // --- the order of the sources, with the real downloader and a stand-in for fetch ---
  const stub = (handler: (url: string) => Response | 'throw') => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); const r = handler(url); if (r === 'throw') throw new TypeError('network'); return r; }));
    return calls;
  };
  const noImage: SpriteLoaders['image'] = async () => null;
  // The real byte-fetching code, with the image-element fallback switched off, so only the order of sources is under test.
  const viaBlobOnly = (_h?: number, _b?: number): SpriteLoaders => ({ blob: fetchAsBlob, image: noImage });

  it('uses the fan-made sprite when there is one, and asks for nothing else', async () => {
    const calls = stub(() => new Response(png(), { status: 200 }));
    const got = await downloadFusion(1, 2, viaBlobOnly(1, 2), false);
    expect(got.via).toBe('custom');
    expect(got.file.name).toBe('Fusion 1.2.png');
    expect(got.file.type).toBe('image/png');
    expect(calls).toEqual([urls(1, 2)[0]]);
  });
  it('goes to the second source when the first has no such picture, then to the third', async () => {
    let calls = stub((u) => (u.includes('/custom/') ? new Response('404: Not Found', { status: 404 }) : new Response(png(), { status: 200 })));
    expect((await downloadFusion(3, 4, viaBlobOnly(3, 4), false)).via).toBe('generated');
    expect(calls).toEqual([urls(3, 4)[0], urls(3, 4)[1]]);
    calls = stub((u) => (u.includes('digitaloceanspaces') ? new Response('404', { status: 404 }) : new Response(png(), { status: 200 })));
    expect((await downloadFusion(5, 6, viaBlobOnly(5, 6), false)).via).toBe('gitlab');
    expect(calls).toEqual(urls(5, 6));
  });
  it('treats a failed request or a server error like a missing picture and moves on', async () => {
    stub((u) => (u.includes('/custom/') ? 'throw' : u.includes('/generated/') ? new Response('oops', { status: 500 }) : new Response(png(), { status: 200 })));
    expect((await downloadFusion(7, 8, viaBlobOnly(7, 8), false)).via).toBe('gitlab');
  });
  it('does not accept something that isn’t a picture', async () => {
    stub((u) => (u.includes('/custom/') ? new Response('<html>sign in</html>', { status: 200 }) : new Response(png(), { status: 200 })));
    expect((await downloadFusion(7, 9, viaBlobOnly(), false)).via).toBe('generated');
  });
  it('explains plainly when none of the three has it, and lets you try again later', async () => {
    stub(() => new Response('nope', { status: 404 }));
    await expect(fetchFusion(9, 10)).rejects.toThrow(/Couldn’t get a fusion picture for #9 \+ #10 — fan-made: not found; generated: not found; GitLab: not found\./);
    stub(() => new Response(png(), { status: 200 }));
    expect((await fetchFusion(9, 10)).via).toBe('custom'); // the failure wasn't cached
  });
  it('keeps what it fetched for the next time', async () => {
    const calls = stub(() => new Response(png(), { status: 200 }));
    await fetchFusion(11, 12); await fetchFusion(11, 12);
    expect(calls).toHaveLength(1);
  });

  // --- blob first, image second ---
  describe('bytes first, then an image element', () => {
    const make = (blob: BlobTry | ((n: number) => BlobTry), image: Blob | null = null) => {
      const log: string[] = [];
      let n = 0;
      const loaders: SpriteLoaders = {
        blob: async (u) => { log.push(`blob ${u}`); n++; return typeof blob === 'function' ? blob(n) : blob; },
        image: async (u) => { log.push(`image ${u}`); return image; },
      };
      return { loaders, log };
    };
    it('does not touch the image fallback when the bytes load', async () => {
      const { loaders, log } = make({ blob: pngBlob() });
      expect('blob' in (await loadSprite('u', loaders))).toBe(true);
      expect(log).toEqual(['blob u']);
    });
    it('falls back to an image element when the bytes can’t be fetched', async () => {
      const { loaders, log } = make({ failed: true, why: 'x' }, pngBlob());
      expect('blob' in (await loadSprite('u', loaders))).toBe(true);
      expect(log).toEqual(['blob u', 'image u']);
    });
    it('does not bother with the image when the picture simply isn’t there (404)', async () => {
      const { loaders, log } = make({ missing: true }, pngBlob());
      expect(await loadSprite('u', loaders)).toMatchObject({ missing: true });
      expect(log).toEqual(['blob u']);
    });
    it('gives up on that address when the image fails too, and the next source is tried', async () => {
      const log: string[] = [];
      const loaders: SpriteLoaders = {
        blob: async (u) => { log.push(`blob ${u}`); return u.includes('/custom/') ? { failed: true, why: 'x' } : { blob: pngBlob() }; },
        image: async (u) => { log.push(`image ${u}`); return null; },
      };
      const got = await downloadFusion(20, 21, loaders, false);
      expect(got.via).toBe('generated');
      expect(log).toEqual([`blob ${urls(20, 21)[0]}`, `image ${urls(20, 21)[0]}`, `blob ${urls(20, 21)[1]}`]);
    });
    it('uses the picture the image element produced when only that way works', async () => {
      const { loaders } = make({ failed: true, why: 'x' }, pngBlob());
      const got = await downloadFusion(22, 23, loaders, false);
      expect(got.via).toBe('custom');
      expect(got.file.size).toBe(pngBlob().size);
    });
  });

  describe('saying why when nothing loads', () => {
    it('names what happened at each source, and says “blocked” only when it wasn’t a plain not-found', async () => {
      const blockedOnes: SpriteLoaders = { blob: async () => ({ failed: true, why: 'couldn’t be reached' }), image: noImage };
      const err = (await downloadFusion(164, 199, blockedOnes, false).catch((e) => e)) as FusionError;
      expect(err).toBeInstanceOf(FusionError);
      expect(err.message).toBe('Couldn’t get a fusion picture for #164 + #199 — fan-made: couldn’t be reached; generated: couldn’t be reached; GitLab: couldn’t be reached.');
      expect(err.blocked).toBe(true);
      const missingOnes: SpriteLoaders = { blob: async () => ({ missing: true }), image: noImage };
      expect(((await downloadFusion(1, 2, missingOnes, false).catch((e) => e)) as FusionError).blocked).toBe(false);
      const mixed: SpriteLoaders = { blob: async (u) => (u.includes('gitlab') ? { failed: true, why: 'server error 500' } : { missing: true }), image: noImage };
      const m = (await downloadFusion(1, 2, mixed, false).catch((e) => e)) as FusionError;
      expect(m.message).toMatch(/fan-made: not found; generated: not found; GitLab: server error 500\./);
      expect(m.blocked).toBe(true);
    });
  });

  describe('the image helper (for sites that show a picture but won’t let an app copy it)', () => {
    const blocked = (log: string[], helperReply: BlobTry): SpriteLoaders => ({
      blob: async (u) => { log.push(u); return u.startsWith('https://wsrv.nl/') ? helperReply : { failed: true, why: WHY.unreachable }; },
      image: async () => null,
    });
    it('asks the helper for the same public address, only after the direct ways fail', async () => {
      const log: string[] = [];
      const got = await loadSprite(urls(6, 143)[0], blocked(log, { blob: pngBlob() }), true);
      expect(got).toMatchObject({ helper: true });
      expect(log).toEqual([urls(6, 143)[0], helperUrl(urls(6, 143)[0])]);
      expect(helperUrl('https://x.test/a b.png')).toBe('https://wsrv.nl/?url=https%3A%2F%2Fx.test%2Fa%20b.png&output=png');
    });
    it('is not used when it is switched off, when the direct way works, or when the site says “not found”', async () => {
      let log: string[] = [];
      expect(await loadSprite('u', blocked(log, { blob: pngBlob() }), false)).toMatchObject({ missing: false });
      expect(log).toEqual(['u']);
      log = [];
      const direct: SpriteLoaders = { blob: async (u) => { log.push(u); return { blob: pngBlob() }; }, image: async () => null };
      expect(await loadSprite('u', direct, true)).not.toHaveProperty('helper');
      expect(log).toEqual(['u']);
      log = [];
      const gone: SpriteLoaders = { blob: async (u) => { log.push(u); return { missing: true }; }, image: async () => null };
      expect(await loadSprite('u', gone, true)).toMatchObject({ missing: true });
      expect(log).toEqual(['u']);
    });
    it('gives a picture for the whole pairing, marked as coming through the helper, from the first source that has it', async () => {
      const log: string[] = [];
      const got = await downloadFusion(6, 143, blocked(log, { blob: pngBlob() }), true);
      expect(got.via).toBe('custom');
      expect(got.helper).toBe(true);
      expect(got.file.name).toBe('Fusion 6.143.png');
    });
    it('still explains when the helper can’t get it either', async () => {
      const log: string[] = [];
      const err = (await downloadFusion(6, 143, blocked(log, { failed: true, why: 'x' }), true).catch((e) => e)) as FusionError;
      expect(err.blocked).toBe(true);
      expect(err.message).toMatch(/fan-made: couldn’t be reached/);
    });
  });
});
