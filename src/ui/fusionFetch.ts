/**
 * Download a Pokémon fusion picture and turn it into an ordinary local file.
 *
 * Checks the configured URLs first, then falls back to active Infinite Fusion CDN mirrors
 * so missing/moved repositories never break round generation.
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

/** Fallback: draw an <img> with crossOrigin="anonymous" onto an offscreen canvas to get a local PNG Blob. */
function grabViaImage(url: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => {
      img.src = '';
      resolve(null);
    }, 12_000);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 288;
        canvas.height = img.naturalHeight || 288;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((blob) => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = url;
  });
}

async function grab(url: string): Promise<Blob | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal,
    });
    if (res.ok) {
      const blob = await res.blob();
      if (await isPng(blob)) return blob;
    }
  } catch {
    // Fall through to Image fallback
  } finally {
    clearTimeout(timer);
  }

  return grabViaImage(url);
}

async function download(head: number, body: number): Promise<FusionPicture> {
  const name = fusionName(head, body);

  // 1. Try custom fan-made sprites (configured URL + active CDN mirrors)
  const customUrls = [
    fusionCustomUrl(head, body),
    `https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/custom/${head}.${body}.png`,
    `https://fusioncalc.com/wp-content/themes/twentytwentyone/pokemon/custom-fusion-sprites-main/CustomBattlers/${head}.${body}.png`,
  ];

  for (const url of customUrls) {
    const custom = await grab(url);
    if (custom) {
      return { file: new File([custom], name, { type: 'image/png' }), via: 'custom' };
    }
  }

  // 2. Fallback to auto-generated sprites (configured URL + active CDN mirrors)
  const autoUrls = [
    fusionAutogenUrl(head, body),
    `https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com/generated/${head}.${body}.png`,
    `https://fusioncalc.com/wp-content/themes/twentytwentyone/pokemon/autogen-fusion-sprites-master/Battlers/${head}/${head}.${body}.png`,
  ];

  for (const url of autoUrls) {
    const auto = await grab(url);
    if (auto) {
      return { file: new File([auto], name, { type: 'image/png' }), via: 'autogen' };
    }
  }

  throw new FusionError(
    `Couldn’t get a fusion picture for #${head} + #${body}. Check you’re online and try again — or add a picture yourself.`
  );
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
