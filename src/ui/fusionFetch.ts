/**
 * Download a Pokémon fusion picture and turn it into an ordinary local file.
 *
 * Two public sprite collections hold fusion pictures, and both are asked for exactly the two Pokédex numbers
 * (nothing of yours goes anywhere):
 *   1. the fan-made sprite, where an artist has drawn that pairing by hand (looked at first), and
 *   2. the auto-generated sprite, which exists for every pairing (the fallback).
 * Like the official artwork, the picture is fetched once as bytes and kept as a File, so the preview and the
 * MP4/WebM export only ever see local data: the canvas can never be "tainted" by another website's picture.
 */
import { fusionAutogenUrl, fusionCustomUrl, fusionName } from '../core/pokedex';

export type FusionSource = 'custom' | 'autogen';
export interface FusionPicture { file: File; via: FusionSource }

export class FusionError extends Error {}

const cache = new Map<string, Promise<FusionPicture>>();

/** Is this really a PNG? (A broken link or a sign-in page must never end up as a "picture".) */
async function isPng(blob: Blob): Promise<boolean> {
  if (blob.size < 8) return false;
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return [0x89, 0x50, 0x4e, 0x47].every((b, i) => head[i] === b);
}

async function grab(url: string): Promise<Blob | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    return (await isPng(blob)) ? blob : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function download(head: number, body: number): Promise<FusionPicture> {
  const name = fusionName(head, body);
  const custom = await grab(fusionCustomUrl(head, body));
  if (custom) return { file: new File([custom], name, { type: 'image/png' }), via: 'custom' };
  const auto = await grab(fusionAutogenUrl(head, body));
  if (auto) return { file: new File([auto], name, { type: 'image/png' }), via: 'autogen' };
  throw new FusionError(`Couldn’t get a fusion picture for #${head} + #${body}. Check you’re online and try again — or add a picture yourself.`);
}

/** The fusion of two Pokémon (head number, then body number) as a local file; the fan-made sprite if there is one. Cached for this session. */
export function fetchFusion(head: number, body: number): Promise<FusionPicture> {
  const key = `${head}.${body}`;
  let p = cache.get(key);
  if (!p) {
    p = download(head, body);
    cache.set(key, p);
    p.catch(() => cache.delete(key)); // a failed try can be retried
  }
  return p;
}
