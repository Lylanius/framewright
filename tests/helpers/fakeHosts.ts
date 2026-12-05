import { type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { chainFor } from './pokeChains';

// PokéAPI and the artwork / cry host stood in for by local data, shared by the quiz tests.
const f = (n: string) => path.resolve('tests/fixtures', n);
export const FX = JSON.parse(fs.readFileSync(f('pokeapi-fixture.json'), 'utf8')) as { types: Record<string, string[]>; names: Record<string, string>; legendary: number[]; mythical: number[] };
const GENS = [[1, 151], [152, 251], [252, 386], [387, 493], [494, 649], [650, 721], [722, 809], [810, 905], [906, 1025]];
const genOf = (id: number) => GENS.findIndex(([a, b]) => id >= a && id <= b) + 1;
/** In the stand-in host, a fan-made fusion sprite exists when head + body is a multiple of 3. */
export const hasFanSprite = (head: number, body: number): boolean => (head + body) % 3 === 0;
export const CORS = { 'access-control-allow-origin': '*' };

const stats = (id: number) => ({ weight: 100 + ((id * 37) % 900), height: 3 + ((id * 11) % 40), speed: 20 + ((id * 13) % 100), attack: 30 + ((id * 17) % 90) });

/** What a stand-in sprite host does for a request: send the picture, say it isn't there (404), fail (500), or drop the connection. */
export type FusionReply = 'ok' | 'missing' | 'error' | 'abort';
/** Decide each sprite request: which pairing, which source, and how many times this exact address has been asked for so far (1 = first). */
export type FusionRule = (head: number, body: number, via: 'custom' | 'generated' | 'gitlab', nth: number) => FusionReply;
/** Default: a fan-made sprite exists only for some pairings; the generated one exists for all. */
export const defaultFusionRule: FusionRule = (h, b, via) => (via === 'custom' ? (hasFanSprite(h, b) ? 'ok' : 'missing') : 'ok');

/** `helper`: what the wsrv.nl image helper does when asked for a sprite (default: sends the picture). */
export async function fakeHosts(page: Page, opts: { fusion?: FusionRule; helper?: 'ok' | 'abort' } = {}) {
  const asked: string[] = [];
  const rule = opts.fusion ?? defaultFusionRule;
  const seen = new Map<string, number>();
  const sprite = (via: 'custom' | 'generated' | 'gitlab') => async (route: import('@playwright/test').Route) => {
    const url = route.request().url();
    asked.push(url);
    const m = url.match(/(\d+)\.(\d+)\.png$/);
    if (!m) return route.fulfill({ status: 404, body: 'Not Found', headers: CORS });
    const nth = (seen.get(url) ?? 0) + 1;
    seen.set(url, nth);
    const reply = rule(Number(m[1]), Number(m[2]), via, nth);
    if (reply === 'abort') return route.abort('failed');
    if (reply === 'missing') return route.fulfill({ status: 404, body: '404: Not Found', headers: CORS });
    if (reply === 'error') return route.fulfill({ status: 500, body: 'oops', headers: CORS });
    return route.fulfill({ status: 200, path: f(via === 'generated' ? 'fusion-auto.png' : 'fusion-custom.png'), headers: { 'content-type': 'image/png', ...CORS } });
  };
  await page.route(/^https:\/\/ifd-spaces\.sfo2\.cdn\.digitaloceanspaces\.com\/custom\//, sprite('custom'));
  await page.route(/^https:\/\/ifd-spaces\.sfo2\.cdn\.digitaloceanspaces\.com\/generated\//, sprite('generated'));
  await page.route(/^https:\/\/wsrv\.nl\//, async (route) => {
    const url = route.request().url();
    asked.push(url);
    if (opts.helper === 'abort') return route.abort('failed');
    return route.fulfill({ status: 200, path: f('fusion-custom.png'), headers: { 'content-type': 'image/png', ...CORS } });
  });
  await page.route(/^https:\/\/gitlab\.com\/pokemoninfinitefusion\/customsprites\//, sprite('gitlab'));
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    const url = route.request().url();
    asked.push(url);
    if (/\/cries\//.test(url)) return route.fulfill({ status: 200, path: f('cry.ogg'), headers: { 'content-type': 'audio/ogg', ...CORS } });
    const m = url.match(/official-artwork\/((?:shiny\/)?)(\d+)\.png$/);
    if (!m) return route.fulfill({ status: 404, body: 'Not Found', headers: CORS });
    const file = m[1] ? 'creature-shiny.png' : ['creature.png', 'creature-blue.png', 'creature-pink.png'][Number(m[2]) % 3];
    return route.fulfill({ status: 200, path: f(file), headers: { 'content-type': 'image/png', ...CORS } });
  });
  await page.route('https://pokeapi.co/api/v2/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace('/api/v2/', '');
    const json = (body: unknown) => route.fulfill({ status: 200, body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...CORS } });
    const t = p.match(/^type\/([a-z]+)\/?$/);
    if (t) {
      const pokemon: unknown[] = [];
      for (const [id, ts] of Object.entries(FX.types)) ts.forEach((x, k) => { if (x === t[1]) pokemon.push({ slot: k + 1, pokemon: { name: `p${id}`, url: `https://pokeapi.co/api/v2/pokemon/${id}/` } }); });
      return json({ id: 1, name: t[1], pokemon });
    }
    const e = p.match(/^evolution-chain\/(\d+)\/?$/);
    if (e) { const c = chainFor(Number(e[1])); return c ? json(c) : route.fulfill({ status: 404, body: 'Not Found', headers: CORS }); }
    const pk = p.match(/^pokemon\/(\d+)\/?$/);
    if (pk) {
      const id = Number(pk[1]), st = stats(id);
      return json({
        id, weight: st.weight, height: st.height,
        stats: [{ base_stat: st.speed, stat: { name: 'speed' } }, { base_stat: st.attack, stat: { name: 'attack' } }, { base_stat: 40, stat: { name: 'hp' } }],
        cries: { latest: `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/latest/${id}.ogg`, legacy: `https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon/legacy/${id}.ogg` },
      });
    }
    const s = p.match(/^pokemon-species\/(\d+)\/?$/);
    if (s && FX.names[s[1]]) {
      const id = Number(s[1]), name = FX.names[s[1]];
      return json({
        id, name: name.toLowerCase(), is_legendary: FX.legendary.includes(id), is_mythical: FX.mythical.includes(id),
        generation: { name: `generation-${genOf(id)}`, url: `https://pokeapi.co/api/v2/generation/${genOf(id)}/` },
        names: [{ name: `${name}-ja`, language: { name: 'ja' } }, { name, language: { name: 'en' } }],
        flavor_text_entries: [
          { flavor_text: `${name.toUpperCase()} is a very long-winded Pokémon that rambles on and on about nothing in particular, which makes this entry far too long for a short video.`, language: { name: 'en' } },
          { flavor_text: `${name} loves to nap in the sun.\nIts friends call it ${name.toUpperCase()}.\f`, language: { name: 'en' } },
          { flavor_text: 'ポケモンのせつめい', language: { name: 'ja' } },
        ],
      });
    }
    return route.fulfill({ status: 404, body: 'Not Found', headers: CORS });
  });
  return asked;
}

