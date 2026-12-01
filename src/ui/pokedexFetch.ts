/**
 * Download Pokédex artwork and turn it into an ordinary local file.
 *
 * The picture is fetched once, as bytes (the host allows this from any site),
 * and handed back as a File — so from then on it's stored and drawn exactly
 * like a picture you picked from your phone. The preview and the MP4/WebM
 * export only ever see local data, so the canvas never becomes "tainted" by a
 * picture from another website, and nothing has to be re-downloaded later.
 */
import { artworkName, artworkUrl } from '../core/pokedex';

const cache = new Map<string, Promise<File>>();

export class DexError extends Error {}

async function download(id: number, shiny: boolean): Promise<File> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 20_000);
  let res: Response;
  try {
    res = await fetch(artworkUrl(id, shiny), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
  } catch {
    throw new DexError('Couldn’t reach the Pokédex pictures. Check you’re online and try again.');
  } finally {
    window.clearTimeout(timer);
  }
  if (res.status === 404) throw new DexError(`There’s no ${shiny ? 'shiny ' : ''}artwork for Pokédex #${id}.`);
  if (!res.ok) throw new DexError(`The Pokédex pictures didn’t load (error ${res.status}). Try again in a moment.`);
  const blob = await res.blob();
  if (!blob.size || (blob.type && !blob.type.startsWith('image/'))) throw new DexError(`Pokédex #${id} didn’t come back as a picture.`);
  return new File([blob], artworkName(id, shiny), { type: 'image/png' });
}

/** Official artwork for a Pokédex number as a local file (cached for this session). */
export function fetchArtwork(id: number, shiny = false): Promise<File> {
  const key = `${id}${shiny ? 's' : ''}`;
  let p = cache.get(key);
  if (!p) {
    p = download(id, shiny);
    cache.set(key, p);
    p.catch(() => cache.delete(key)); // a failed try can be retried
  }
  return p;
}
