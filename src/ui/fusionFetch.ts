/**
 * Download a Pokémon fusion picture and turn it into an ordinary local file.
 *
 * Fusion pictures are asked for from three public sprite collections, in this order, until one loads
 * (only the two Pokédex numbers are ever sent; see FUSION_SPRITE_SOURCES in core/pokedex):
 *   1. the fan-made sprite, where an artist has drawn that pairing,
 *   2. the auto-generated sprite, which exists for every pairing,
 *   3. the Infinite Fusion fan-sprite repository, as a last resort.
 * Each address is loaded as plain bytes first (a Blob). If that fails — a blocked or odd response, not a plain
 * "no such picture" — it is loaded again through an <img crossOrigin="anonymous"> and redrawn onto a canvas, which
 * works in some cases the first way doesn't. Some sprite sites show their pictures to a web page but won't let an app
 * copy them (no cross-site permission); for those, as a last resort, the same public address is asked for through the
 * free wsrv.nl image helper, which does allow it (switch it off with the tick-box under Fill rounds). Only the public
 * sprite address is ever sent to the helper — never anything of yours. Either way the result is a File, so the preview and the MP4/WebM
 * export only ever see local data: the canvas can never be "tainted" by another website's picture.
 */
import { fusionName, fusionUrls } from '../core/pokedex';
import { prefs } from '../storage/db';

export type FusionSource = 'custom' | 'generated' | 'gitlab';
export interface FusionPicture { file: File; via: FusionSource; /** True if only the image helper could get it. */ helper?: boolean }

/** The free image helper: it fetches a public picture and hands it back with the cross-site permission the original lacks. */
export const helperUrl = (url: string): string => `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=png`;
const HELPER_KEY = 'fusionHelper';
/** Whether the image helper may be used when a sprite site blocks direct loading (on unless switched off). */
export const helperOn = (): boolean => prefs.get<boolean>(HELPER_KEY, true);
export const setHelperOn = (on: boolean): void => prefs.set(HELPER_KEY, on);

/** Plain-words reasons a source didn't give a picture. */
export const WHY = {
  missing: 'not found',
  unreachable: 'couldn’t be reached (offline, or the site doesn’t let other websites load its pictures)',
  notPicture: 'sent something that isn’t a picture',
  server: (code: number) => `server error ${code}`,
} as const;
const SOURCE_LABEL: Record<FusionSource, string> = { custom: 'fan-made', generated: 'generated', gitlab: 'GitLab' };

export class FusionError extends Error {
  /** True when no source simply said "not found" — i.e. the sources look blocked or unreachable from here, so another pairing won't help. */
  constructor(message: string, readonly blocked = false) { super(message); }
}

const TIMEOUT = 20_000;

/** Is this really a PNG? (A broken link or a sign-in page must never end up as a "picture".) */
async function isPng(blob: Blob): Promise<boolean> {
  if (blob.size < 8) return false;
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return [0x89, 0x50, 0x4e, 0x47].every((b, i) => head[i] === b);
}

/** What happened when a picture was asked for as bytes: it came, it isn't there (404/410), or something went wrong. */
export type BlobTry = { blob: Blob } | { missing: true } | { failed: true; why: string };

/** Way 1: ask for the bytes. */
export async function fetchAsBlob(url: string): Promise<BlobTry> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (res.status === 404 || res.status === 410) return { missing: true };
    if (!res.ok) return { failed: true, why: WHY.server(res.status) };
    const blob = await res.blob();
    return (await isPng(blob)) ? { blob } : { failed: true, why: WHY.notPicture };
  } catch {
    return { failed: true, why: WHY.unreachable };
  } finally {
    clearTimeout(timer);
  }
}

/** Way 2: load it as an image (anonymous cross-origin request, so the canvas stays clean) and redraw it as a PNG. */
export function fetchAsImage(url: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (b: Blob | null) => { if (done) return; done = true; clearTimeout(timer); img.onload = img.onerror = null; resolve(b); };
    const timer = setTimeout(() => finish(null), TIMEOUT);
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onerror = () => finish(null);
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return finish(null);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return finish(null);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0);
        c.toBlob((b) => finish(b && b.size > 8 ? b : null), 'image/png');
      } catch { finish(null); } // a tainted canvas can't be read back
    };
    img.src = url;
  });
}

export interface SpriteLoaders { blob: (url: string) => Promise<BlobTry>; image: (url: string) => Promise<Blob | null> }
const LOADERS: SpriteLoaders = { blob: fetchAsBlob, image: fetchAsImage };

/** What loading one address gave: the picture, or why not (`missing` = the site says it has no such picture). */
export type SpriteResult = { blob: Blob; helper?: boolean } | { why: string; missing: boolean };

/**
 * One address: as bytes first; if that fails (not if the picture simply isn't there), as an image; and, if allowed,
 * as a last resort, through the image helper.
 */
export async function loadSprite(url: string, loaders: SpriteLoaders = LOADERS, useHelper = false): Promise<SpriteResult> {
  const first = await loaders.blob(url);
  if ('blob' in first) return { blob: first.blob };
  if ('missing' in first) return { why: WHY.missing, missing: true };
  const viaImage = await loaders.image(url);
  if (viaImage) return { blob: viaImage };
  if (useHelper) {
    const viaHelper = await loaders.blob(helperUrl(url));
    if ('blob' in viaHelper) return { blob: viaHelper.blob, helper: true };
    if ('missing' in viaHelper) return { why: WHY.missing, missing: true }; // the helper couldn't find it either
  }
  return { why: first.why, missing: false };
}

/** Try every source for a pairing in order; the first picture that loads wins. If none does, the error says why for each. */
export async function downloadFusion(head: number, body: number, loaders: SpriteLoaders = LOADERS, useHelper = helperOn()): Promise<FusionPicture> {
  const name = fusionName(head, body);
  const notes: string[] = [];
  let blocked = false;
  for (const { via, url } of fusionUrls(head, body)) {
    const got = await loadSprite(url, loaders, useHelper);
    if ('blob' in got) return { file: new File([got.blob], name, { type: 'image/png' }), via, helper: got.helper };
    notes.push(`${SOURCE_LABEL[via]}: ${got.why}`);
    if (!got.missing) blocked = true;
  }
  throw new FusionError(`Couldn’t get a fusion picture for #${head} + #${body} — ${notes.join('; ')}.`, blocked);
}

const cache = new Map<string, Promise<FusionPicture>>();

/** The fusion of two Pokémon (head number, then body number) as a local file, from the first source that has it. Cached for this session. */
export function fetchFusion(head: number, body: number): Promise<FusionPicture> {
  const key = `${head}.${body}`;
  let p = cache.get(key);
  if (!p) {
    p = downloadFusion(head, body);
    cache.set(key, p);
    p.catch(() => cache.delete(key)); // a failed try can be retried
  }
  return p;
}
