/**
 * Proper Pokémon TCG card fronts from TCGdex (api.tcgdex.net), fetched once
 * into ordinary local files — exactly like Pokédex artwork. Only the set/card
 * being asked for is sent; nothing is uploaded, and no card scans are bundled
 * with Framewright. Both the API and the image host send
 * `Access-Control-Allow-Origin: *`, so the browser can read them directly.
 */

export interface TcgSet {
  id: string;
  name: string;
  cardCount?: number;
}

export interface TcgCard {
  id: string;
  /** Printed number in the set, e.g. "5" for Fossil Gengar 5/62. */
  localId: string;
  name: string;
  /** Base image address; append `/low.webp` or `/high.png`. */
  image: string;
}

export class TcgError extends Error {}

const API = 'https://api.tcgdex.net/v2/en';

type FetchFn = typeof fetch;

async function getJson(url: string, fetchFn: FetchFn, what: string): Promise<unknown> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 20_000);
  let res: Response;
  try {
    res = await fetchFn(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
  } catch {
    throw new TcgError(`Couldn’t reach the card library (${what}). Check you’re online, or use your own pictures below.`);
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) throw new TcgError(`The card library didn’t load (${what}, error ${res.status}). Try again in a moment, or use your own pictures.`);
  try {
    return await res.json();
  } catch {
    throw new TcgError(`The card library sent something unreadable (${what}). Try again in a moment.`);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Every English set TCGdex knows, in release order. */
export async function fetchTcgSets(fetchFn: FetchFn = fetch): Promise<TcgSet[]> {
  const data = await getJson(`${API}/sets`, fetchFn, 'set list');
  if (!Array.isArray(data)) throw new TcgError('The card library sent an unexpected set list.');
  return data.flatMap((s) => {
    if (!isRecord(s) || typeof s.id !== 'string' || typeof s.name !== 'string') return [];
    const count = isRecord(s.cardCount) && typeof s.cardCount.total === 'number' ? s.cardCount.total : undefined;
    return [{ id: s.id, name: s.name, cardCount: count }];
  });
}

/** The cards in one set that have a proper card-front picture. */
export async function fetchTcgCards(setId: string, fetchFn: FetchFn = fetch): Promise<TcgCard[]> {
  const data = await getJson(`${API}/sets/${encodeURIComponent(setId)}`, fetchFn, 'cards');
  if (!isRecord(data) || !Array.isArray(data.cards)) throw new TcgError('That set didn’t come back with any cards.');
  return data.cards.flatMap((c) => {
    if (!isRecord(c) || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.image !== 'string' || !c.image) return [];
    return [{ id: c.id, localId: String(c.localId ?? ''), name: c.name, image: c.image }];
  });
}

/** Card-front picture address: `low` for thumbnails, `high` (600×825) for the video. */
export const tcgCardImageUrl = (card: TcgCard, quality: 'low' | 'high'): string =>
  `${card.image}/${quality === 'high' ? 'high.png' : 'low.webp'}`;

/** "Gengar 5/62" style label for the timeline and picker. */
export const tcgCardLabel = (card: TcgCard, setTotal?: number): string =>
  setTotal ? `${card.name} ${card.localId}/${setTotal}` : `${card.name} ${card.localId}`;

/** Download one full card front as a local file, ready for importFiles. */
export async function fetchTcgCardFile(card: TcgCard, setName: string, fetchFn: FetchFn = fetch): Promise<File> {
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), 30_000);
  let res: Response;
  try {
    res = await fetchFn(tcgCardImageUrl(card, 'high'), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
  } catch {
    throw new TcgError(`Couldn’t download ${card.name}. Check you’re online and try again.`);
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) throw new TcgError(`Couldn’t download ${card.name} (error ${res.status}).`);
  const blob = await res.blob();
  if (!blob.size || (blob.type && !blob.type.startsWith('image/'))) throw new TcgError(`${card.name} didn’t come back as a picture.`);
  const safe = `${setName} ${card.localId} ${card.name}`.replace(/[^\w\- ]+/g, '').trim() || card.id;
  return new File([blob], `${safe}.png`, { type: 'image/png' });
}
