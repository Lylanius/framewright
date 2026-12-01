/**
 * Pokédex artwork addresses (PokeAPI's public sprite collection on GitHub).
 * Only the number goes out; nothing of yours is sent anywhere.
 */
export const ARTWORK_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork';

/** Official artwork for a Pokédex number, normal or shiny. */
export function artworkUrl(id: number, shiny = false): string {
  return `${ARTWORK_BASE}/${shiny ? 'shiny/' : ''}${id}.png`;
}

/**
 * A Pokédex number typed by hand: "25", "#025", " 6 " → 25, 25, 6.
 * Blank or not a whole number from 1 to 99999 → null.
 * (Alternate forms live at 10001 and up, so those work too.)
 */
export function parseDex(s: string): number | null {
  const t = s.trim().replace(/^#/, '');
  if (!/^\d{1,5}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 ? n : null;
}

/** File name for a fetched picture, e.g. "Pokédex #025 shiny.png". */
export function artworkName(id: number, shiny = false): string {
  return `Pokédex #${String(id).padStart(3, '0')}${shiny ? ' shiny' : ''}.png`;
}
