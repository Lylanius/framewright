import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// "Fill rounds from a generation" in every quiz style, with PokéAPI and the
// artwork host stood in for by local copies of their real data (the fixture
// is PokéAPI's own types, English names and legendary/mythical lists).
const f = (n: string) => path.resolve('tests/fixtures', n);
const FX = JSON.parse(fs.readFileSync(f('pokeapi-fixture.json'), 'utf8')) as { types: Record<string, string[]>; names: Record<string, string>; legendary: number[]; mythical: number[] };
const GENS = [[1, 151], [152, 251], [252, 386], [387, 493], [494, 649], [650, 721], [722, 809], [810, 905], [906, 1025]];
const genOf = (id: number) => GENS.findIndex(([a, b]) => id >= a && id <= b) + 1;
const types = (id: number) => FX.types[id] ?? [];

async function openQuizMaker(page: Page, isMobile: boolean, fromHome = true) {
  if (fromHome) await page.getByRole('button', { name: /^TikTok/ }).click();
  if (isMobile) await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap();
  else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}

/** Official artwork: any number gets one of the test pictures. Returns the addresses asked for. */
async function fakeArtwork(page: Page) {
  const asked: string[] = [];
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    const url = route.request().url();
    asked.push(url);
    const m = url.match(/official-artwork\/((?:shiny\/)?)(\d+)\.png$/);
    if (!m) return route.fulfill({ status: 404, body: 'Not Found', headers: { 'access-control-allow-origin': '*' } });
    const n = Number(m[2]);
    const file = m[1] ? 'creature-shiny.png' : ['creature.png', 'creature-blue.png', 'creature-pink.png'][n % 3];
    return route.fulfill({ status: 200, path: f(file), headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' } });
  });
  return asked;
}

/** PokéAPI's /type/{name} and /pokemon-species/{id}, answered from the fixture. Returns the paths asked for. */
async function fakePokeApi(page: Page) {
  const asked: string[] = [];
  await page.route('https://pokeapi.co/api/v2/**', async (route) => {
    const p = new URL(route.request().url()).pathname.replace('/api/v2/', '');
    asked.push(p);
    const json = (body: unknown) => route.fulfill({ status: 200, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    const t = p.match(/^type\/([a-z]+)\/?$/);
    if (t) {
      const pokemon: { slot: number; pokemon: { name: string; url: string } }[] = [];
      for (const [id, ts] of Object.entries(FX.types)) ts.forEach((x, k) => { if (x === t[1]) pokemon.push({ slot: k + 1, pokemon: { name: `p${id}`, url: `https://pokeapi.co/api/v2/pokemon/${id}/` } }); });
      // Real lists also hold alternate forms (10001+), which must be ignored.
      pokemon.push({ slot: 1, pokemon: { name: 'some-form', url: 'https://pokeapi.co/api/v2/pokemon/10100/' } });
      return json({ id: 1, name: t[1], pokemon });
    }
    const s = p.match(/^pokemon-species\/(\d+)\/?$/);
    if (s && FX.names[s[1]]) {
      const id = Number(s[1]);
      return json({
        id, name: FX.names[s[1]].toLowerCase(), is_legendary: FX.legendary.includes(id), is_mythical: FX.mythical.includes(id),
        generation: { name: `generation-${genOf(id)}`, url: `https://pokeapi.co/api/v2/generation/${genOf(id)}/` },
        names: [{ name: `${FX.names[s[1]]}-ja`, language: { name: 'ja' } }, { name: FX.names[s[1]], language: { name: 'en' } }],
      });
    }
    return route.fulfill({ status: 404, body: 'Not Found', headers: { 'access-control-allow-origin': '*' } });
  });
  return asked;
}

const fillFrom = async (page: Page, gen: string, rounds: string) => {
  await page.getByLabel('Generation', { exact: true }).selectOption(gen);
  await page.getByLabel('How many rounds', { exact: true }).selectOption(rounds);
  await page.getByRole('button', { name: `Fill ${rounds} round${rounds === '1' ? '' : 's'}` }).click();
};
const project = (page: Page) => page.evaluate(() => (window as any).__fw.app.getState().project);

test('who’s that: filled from a generation — official picture, its real name as the answer, three names from the same gen', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  const art = await fakeArtwork(page);
  const api = await fakePokeApi(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await fillFrom(page, '1', '3');
  await expect(page.locator('.quiz-round img')).toHaveCount(3, { timeout: 60_000 });
  await expect(page.locator('.quiz-round')).toHaveCount(3);
  const ids = art.map((u) => Number(u.match(/(\d+)\.png$/)![1]));
  expect(ids).toHaveLength(3);
  for (const [i, id] of ids.entries()) {
    expect(genOf(id)).toBe(1);
    const answers = await Promise.all(['A', 'B', 'C', 'D'].map((l) => page.getByLabel(`Round ${i + 1} answer ${l}`).inputValue()));
    expect(new Set(answers).size).toBe(4);
    // The ticked answer is the Pokémon's English name from PokéAPI (proper spelling, not the lower-case id).
    const ticked = await Promise.all(['A', 'B', 'C', 'D'].map((l) => page.locator('.quiz-round').nth(i).getByLabel(`Answer ${l} is correct`).isChecked()));
    expect(answers[ticked.indexOf(true)]).toBe(FX.names[id]);
    // The wrong answers are other Gen 1 Pokémon.
    for (const a of answers) expect(genOf(Number(Object.keys(FX.names).find((k) => FX.names[k] === a)))).toBe(1);
  }
  expect(api.filter((p) => p.startsWith('type/'))).toHaveLength(18);
  await page.screenshot({ path: `test-results/fill-guess-${isMobile ? 'phone' : 'desktop'}.png` });
  await page.getByRole('button', { name: /Add 3 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 3 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  const texts: string[] = (await project(page)).tracks.flatMap((t: any) => t.clips).map((c: any) => c.text?.content ?? '');
  for (const id of ids) expect(texts.some((t) => t.includes(FX.names[id]))).toBe(true);
  // Remembered: the next fill skips them, and the type lists aren't downloaded again.
  const used = await page.evaluate(() => JSON.parse(localStorage.getItem('fw:quizUsedDex') ?? '{}').guess);
  expect([...used].sort()).toEqual([...ids].sort());
  await openQuizMaker(page, isMobile, false);
  await expect(page.locator('.gen-fill')).toContainText('3 used');
  await page.reload(); // a fresh start: the type lists come from this device now
  await openQuizMaker(page, isMobile);
  api.length = 0; art.length = 0;
  await fillFrom(page, '1', '2');
  await expect(page.locator('.quiz-round img')).toHaveCount(2, { timeout: 60_000 });
  expect(api.filter((p) => p.startsWith('type/'))).toHaveLength(0);
  for (const u of art) expect(ids).not.toContain(Number(u.match(/(\d+)\.png$/)![1]));
});

test('odd one out: filled rounds are real trivia (types, generation, legendary) with a one-line reveal note', async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  await fakeArtwork(page);
  await fakePokeApi(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Odd one out' }).click();
  await expect(page.getByLabel('Order', { exact: true })).toHaveCount(0); // trivia picks its own Pokémon
  await fillFrom(page, '1', '6');
  await expect(page.locator('.shiny-round')).toHaveCount(6);
  await expect(page.locator('.shiny-slot img')).toHaveCount(24, { timeout: 90_000 });
  const notes: string[] = [];
  for (let i = 0; i < 6; i++) {
    const n = await Promise.all(['Odd', 'Match 1', 'Match 2', 'Match 3'].map((l) => page.getByLabel(`Round ${i + 1} ${l} Pokédex number`).inputValue().then(Number)));
    const [odd, ...m] = n;
    const note = await page.getByLabel(`Round ${i + 1} reveal note`).inputValue();
    notes.push(note);
    expect(new Set(n).size).toBe(4);
    let r: RegExpMatchArray | null;
    // Whatever the question, it's true.
    if ((r = note.match(/^NOT ([A-Z]+)-TYPE$/))) { const t = r[1].toLowerCase(); expect(types(odd)).not.toContain(t); for (const x of m) expect(types(x)).toContain(t); }
    else if ((r = note.match(/^PURE ([A-Z]+)-TYPE$/))) { const t = r[1].toLowerCase(); expect(types(odd)).toEqual([t]); for (const x of m) { expect(types(x)).toContain(t); expect(types(x)).toHaveLength(2); } }
    else if ((r = note.match(/^ONLY ([A-Z]+)-TYPE$/))) { const t = r[1].toLowerCase(); expect(types(odd)).toContain(t); for (const x of m) expect(types(x)).not.toContain(t); }
    else if ((r = note.match(/^GEN (\d) POKÉMON$/))) { expect(genOf(odd)).toBe(Number(r[1])); for (const x of m) { expect(genOf(x)).not.toBe(Number(r[1])); expect(genOf(x)).toBe(genOf(m[0])); } }
    else if (note === 'LEGENDARY' || note === 'MYTHICAL') { expect((note === 'LEGENDARY' ? FX.legendary : FX.mythical)).toContain(odd); for (const x of m) { expect(FX.legendary).not.toContain(x); expect(FX.mythical).not.toContain(x); } }
    else throw new Error(`Unexpected note “${note}”`);
  }
  expect(new Set(notes).size).toBe(6); // a different question every round
  const letters = await page.locator('.shiny-answer b').allTextContents();
  expect(letters).toHaveLength(6);
  await page.locator('.shiny-round').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/fill-odd-${isMobile ? 'phone' : 'desktop'}.png` });
  await page.getByRole('button', { name: /Add 6 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 6 quiz rounds/ })).toBeVisible({ timeout: 120_000 });
  const clips = (await project(page)).tracks.flatMap((t: any) => t.clips);
  for (const note of notes) {
    const label = clips.find((c: any) => c.text?.content === note);
    expect(label, note).toBeTruthy();
    expect(label.text.singleLine).toBe(true);
    expect(label.text.content).not.toContain('\n');
  }
  // Show the first reveal with its note.
  const first = clips.find((c: any) => c.text?.content === notes[0]);
  await page.evaluate((t) => { (window as any).__fw.time.getState().setTime(t); (window as any).__fwPlayer?.seek(t); }, first.start + 0.6);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/fill-odd-reveal-${isMobile ? 'phone' : 'desktop'}.png` });
});

test('spot the fake shiny: filled rounds get “FAKE RECOLOR” as the reveal note; detail detective rounds fill too', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  await fakeArtwork(page);
  await fakePokeApi(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Spot the fake shiny' }).click();
  await fillFrom(page, '3', '2');
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  for (const i of [1, 2]) await expect(page.getByLabel(`Round ${i} reveal note`)).toHaveValue('FAKE RECOLOR');
  await page.getByRole('radio', { name: 'Detail detective' }).click();
  await fillFrom(page, '3', '2');
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  for (const i of [1, 2]) expect(Number(await page.getByLabel(`Round ${i} Pokédex number`).inputValue())).toBeGreaterThanOrEqual(252);
});
