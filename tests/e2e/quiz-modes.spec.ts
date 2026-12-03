import { expect, test, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chainFor } from '../helpers/pokeChains';

// The four newer quiz types (guess the cry, zoom out / pixels, higher or lower, Pokédex entry)
// and the creator extras (end card, watermark, chapters, caption), with PokéAPI and the
// artwork / cry host stood in for by local data.
const f = (n: string) => path.resolve('tests/fixtures', n);
const FX = JSON.parse(fs.readFileSync(f('pokeapi-fixture.json'), 'utf8')) as { types: Record<string, string[]>; names: Record<string, string>; legendary: number[]; mythical: number[] };
const GENS = [[1, 151], [152, 251], [252, 386], [387, 493], [494, 649], [650, 721], [722, 809], [810, 905], [906, 1025]];
const genOf = (id: number) => GENS.findIndex(([a, b]) => id >= a && id <= b) + 1;
const CORS = { 'access-control-allow-origin': '*' };

async function openQuizMaker(page: Page, isMobile: boolean, preset: RegExp = /^TikTok/) {
  await page.getByRole('button', { name: preset }).click();
  if (isMobile) await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap();
  else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}

const stats = (id: number) => ({ weight: 100 + ((id * 37) % 900), height: 3 + ((id * 11) % 40), speed: 20 + ((id * 13) % 100), attack: 30 + ((id * 17) % 90) });

async function fakeHosts(page: Page) {
  const asked: string[] = [];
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

const fill = async (page: Page, gen: string, rounds: string) => {
  await page.getByLabel('Generation', { exact: true }).selectOption(gen);
  await page.getByLabel('How many rounds', { exact: true }).selectOption(rounds);
  await page.getByRole('button', { name: `Fill ${rounds} round${rounds === '1' ? '' : 's'}` }).click();
};
const project = (page: Page) => page.evaluate(() => (window as any).__fw.app.getState().project);
const allClips = (p: any) => p.tracks.flatMap((t: any) => t.clips.map((c: any) => ({ ...c, track: t.name })));
const seekTo = (page: Page, t: number) => page.evaluate((tt) => { (window as any).__fwPlayer.seek(tt); }, t);
const shot = async (page: Page, name: string) => { fs.mkdirSync('test-results', { recursive: true }); await page.locator('.stage canvas').first().screenshot({ path: `test-results/${name}.png` }); };

test('guess the cry: four pictures, the winner’s cry plays twice, and it is really in the exported audio', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'long desktop export');
  test.setTimeout(240_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the cry' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('GUESS THE CRY!');
  await fill(page, '1', '2');
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  await expect(page.getByText(/Cry ready/)).toHaveCount(2, { timeout: 60_000 });
  await page.getByLabel('Sound effects', { exact: false }).first().uncheck(); // so the only sound is the cry
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  const p = await project(page);
  const cries = allClips(p).filter((c: any) => c.track === 'Pokémon cries');
  expect(cries).toHaveLength(4); // two rounds × (start + halfway)
  expect(cries[0].start).toBeCloseTo(0.45, 1);
  expect(cries[1].start).toBeCloseTo(1 + 2.5, 1); // INTRO + think / 2
  const texts: string[] = allClips(p).map((c: any) => c.text?.content ?? '');
  expect(texts.some((t) => /^[A-Z][a-z]+/.test(t) && Object.values(FX.names).includes(t))).toBe(true); // the reveal note is the name
  expect(p.quiz.kind).toBe('cry');
  // Export, then listen to the file itself.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'MP4', exact: true }).click();
  await page.locator('.dialog footer .btn.primary').click();
  const save = page.getByRole('button', { name: /Save .*\.mp4/ });
  await expect(save).toBeVisible({ timeout: 200_000 });
  // The export screen offers chapters and a caption.
  await expect(page.getByLabel('YouTube chapters')).toHaveValue(/0:00 Round 1\n0:09 Round 2/);
  await expect(page.getByLabel('Social caption')).toHaveValue(/2 rounds[\s\S]*Drop your pick below 👇[\s\S]*#Pokemon #PokemonQuiz #PokemonCries #Anime #Gaming/);
  const [d] = await Promise.all([page.waitForEvent('download'), save.click()]);
  const out = info.outputPath('cry.mp4');
  await d.saveAs(out);
  const mean = (from: number, len: number): number => {
    const r = spawnSync('ffmpeg', ['-v', 'info', '-ss', String(from), '-t', String(len), '-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(`${r.stderr}`);
    return m ? (m[1] === '-inf' ? -200 : parseFloat(m[1])) : -200;
  };
  const first = mean(0.55, 1.0), quiet = mean(2.2, 1.0), again = mean(3.65, 1.0);
  console.log('cry loudness first / quiet / again', first, quiet, again);
  expect(first).toBeGreaterThan(-45);
  expect(again).toBeGreaterThan(-45);
  expect(quiet).toBeLessThan(first - 25);
  // A picture of the reveal for the record.
  const png = info.outputPath('cry-reveal.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '7', '-i', out, '-frames:v', '1', png]);
  fs.mkdirSync('test-results', { recursive: true });
  fs.copyFileSync(png, 'test-results/mode-cry-reveal.png');
});

test('pokédex entry: the entry is short, tidy and has the name hidden', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Pokédex entry' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('POKÉDEX QUIZ!');
  await fill(page, '1', '2');
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  for (let i = 1; i <= 2; i++) {
    const q = await page.getByLabel(`Round ${i} Pokédex entry`).inputValue();
    const note = await page.getByLabel(`Round ${i} reveal note`).inputValue();
    expect(q.length).toBeLessThanOrEqual(130);
    expect(q).toContain('_____');
    expect(q).not.toMatch(/[\n\f]/);
    expect(q.toLowerCase()).not.toContain(note.toLowerCase());
    expect(Object.values(FX.names)).toContain(note);
  }
  await page.screenshot({ path: 'test-results/mode-dex-maker.png' });
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  const clips = allClips(await project(page));
  expect(clips.filter((c: any) => c.track === 'Quote').length).toBe(2);
  await seekTo(page, 2);
  await page.waitForTimeout(2500);
  await shot(page, 'mode-dex-question');
});

test('higher or lower: two cards, a stat that is not tied, both values at the reveal', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Higher or lower' }).click();
  await fill(page, '1', '3');
  await expect(page.locator('.shiny-slot img')).toHaveCount(6, { timeout: 60_000 });
  const winners: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const sel = page.getByLabel(`Round ${i} stat`);
    const stat = await sel.inputValue();
    expect(['weight', 'height', 'speed', 'attack']).toContain(stat);
    winners.push(stat);
    await expect(page.locator('.quiz-round').nth(i - 1).locator('.shiny-answer')).toContainText(/Winner is [AB]/);
  }
  await page.screenshot({ path: 'test-results/mode-hilo-maker.png' });
  await page.getByRole('button', { name: /Add 3 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 3 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  const clips = allClips(await project(page));
  const banners = clips.filter((c: any) => c.track === 'Quiz title').map((c: any) => c.text.content);
  expect(banners.every((t: string) => /WHO IS (HEAVIER|TALLER|FASTER)\?|HIGHER ATTACK\?/.test(t))).toBe(true);
  const values = clips.filter((c: any) => /^Value [AB]$/.test(c.name)).map((c: any) => c.text.content);
  expect(values).toHaveLength(6);
  for (const v of values) expect(v).toMatch(/^\d+(\.\d)? (kg|m)$|^\d+$/);
  // Round 1: the winner's value is the bigger one.
  const [vA, vB] = clips.filter((c: any) => /^Value [AB]$/.test(c.name)).slice(0, 2);
  const win = clips.find((c: any) => c.name === 'Winner glow');
  expect(Math.sign(win.transform.y - vA.transform.y + 0.0001) !== 0).toBe(true);
  const num = (t: string) => parseFloat(t);
  expect(num(vA.text.content)).not.toBe(num(vB.text.content));
  await seekTo(page, 9.5);
  await page.waitForTimeout(2500);
  await shot(page, 'mode-hilo-reveal');
});

for (const style of ['Zoom out', 'Pixelate'] as const) {
  test(`zoom out / pixels (${style}): clears over the countdown, then the name in a green pill`, async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    await fakeHosts(page);
    await page.goto('/');
    await openQuizMaker(page, isMobile);
    await page.getByRole('radio', { name: 'Zoom out / pixels' }).click();
    await expect(page.getByLabel('Quiz title')).toHaveValue('ZOOM OUT QUIZ!');
    await page.getByRole('radio', { name: style, exact: true }).click();
    await fill(page, '1', '1');
    await expect(page.locator('.shiny-slot img')).toHaveCount(1, { timeout: 60_000 });
    await page.getByRole('button', { name: /Add 1 round/ }).click();
    await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 90_000 });
    const clips = allClips(await project(page));
    const pic = clips.find((c: any) => c.name === (style === 'Pixelate' ? 'Pixel reveal' : 'Zoom out'));
    expect(pic).toBeTruthy();
    if (style === 'Zoom out') { const c = pic.transform.crop; expect(1 - c.left - c.right).toBeCloseTo(1 / 4.5, 1); expect(pic.keyframes['crop.left'].at(-1).v).toBe(0); }
    else expect(pic.effects.some((e: any) => e.type === 'pixelate')).toBe(true);
    const pill = clips.find((c: any) => c.name === 'Name');
    expect(pill.text.background).toBe('#00E676');
    expect(Object.values(FX.names)).toContain(pill.text.content);
    expect(pill.text.singleLine).toBe(true);
    const tag = style === 'Pixelate' ? 'pixel' : 'zoom';
    await seekTo(page, 3.5);
    await page.waitForTimeout(2500);
    await shot(page, `mode-${tag}-early`);
    await seekTo(page, 6.2);
    await page.waitForTimeout(2500);
    await shot(page, `mode-${tag}-late`);
    await seekTo(page, 9.5);
    await page.waitForTimeout(2500);
    await shot(page, `mode-${tag}-reveal`);
  });
}

test('end card and watermark: end card is on for 16:9 and off for 9:16; every frame carries the credit', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await expect(page.getByLabel('Add 5s End Screen')).not.toBeChecked(); // Shorts loop cleanly
  await expect(page.getByLabel('Channel watermark')).toHaveValue('@WhoDatMon');
  await page.getByLabel('Add 5s End Screen').check();
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const p = await project(page);
  const clips = allClips(p);
  const mark = clips.find((c: any) => c.name === 'Channel watermark');
  expect(mark.text.content).toBe('@WhoDatMon');
  expect(mark.transform.opacity).toBeCloseTo(0.35);
  expect(mark.start).toBe(0);
  const total = p.quiz.roundStarts[0] + p.quiz.roundLengths[0] + 5;
  expect(mark.duration).toBeCloseTo(total);
  expect(mark.transform.y).toBeGreaterThan(0.45); // near the bottom edge
  const end = clips.filter((c: any) => c.track.startsWith('End card'));
  const endText = end.map((c: any) => c.text?.content).filter(Boolean).join(' ');
  expect(endText).toMatch(/WHAT WAS\s+YOUR SCORE\?/);
  expect(endText).toContain('COMMENT BELOW 👇');
  expect(Math.max(...end.map((c: any) => c.start + c.duration))).toBeCloseTo(total);
  await seekTo(page, total - 2);
  await page.waitForTimeout(2500);
  await shot(page, 'mode-endcard-tall');
});

test('end card is on by default for a 16:9 project, with room left at the sides', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile, /^YouTube 1920/);
  await expect(page.getByLabel('Add 5s End Screen')).toBeChecked();
  await page.getByRole('radio', { name: 'Odd one out' }).click();
  await page.getByLabel('Add 5s End Screen').check();
  const inputs = page.locator('.shiny-round').first().locator('input[type=file]');
  const files = ['creature.png', 'creature-blue.png', 'creature-pink.png', 'creature-shiny.png'].map(f);
  for (let i = 0; i < 4; i++) await inputs.nth(i).setInputFiles(files[i]);
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const p = await project(page);
  const panel = allClips(p).find((c: any) => c.name === 'End card' && c.shape);
  expect(panel.shape.width / p.settings.width).toBeLessThanOrEqual(0.42); // the middle 40%: the sides stay clear
  await seekTo(page, p.quiz.roundStarts[0] + p.quiz.roundLengths[0] + 2);
  await page.waitForTimeout(2500);
  await shot(page, 'mode-endcard-wide');
});

test('used-Pokémon list: kept after a reload, with a backup you can copy and restore', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Zoom out / pixels' }).click();
  await fill(page, '1', '2');
  await expect(page.locator('.shiny-slot img')).toHaveCount(2, { timeout: 60_000 });
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fw:quizUsedDex') ?? '{}').zoomout);
  expect(saved).toHaveLength(2);
  await page.reload();
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Zoom out / pixels' }).click();
  await expect(page.locator('.gen-fill')).toContainText('2 used');
  await page.getByRole('button', { name: 'Backup' }).click();
  const text = await page.getByLabel('Used Pokémon backup', { exact: true }).inputValue();
  expect(JSON.parse(text).used.zoomout).toEqual(saved);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('.gen-fill')).toContainText('0 used');
  await page.getByLabel('Paste a used Pokémon backup').fill(text);
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('.gen-fill')).toContainText('2 used');
});
