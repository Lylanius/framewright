import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { FX, fakeHosts, hasFanSprite, type FusionRule } from '../helpers/fakeHosts';

const DO = 'https://ifd-spaces.sfo2.cdn.digitaloceanspaces.com';
const GITLAB = 'https://gitlab.com/pokemoninfinitefusion/customsprites/-/raw/master/CustomBattlers';

// "Guess the fusion": two Pokédex numbers → the fused sprite (fan-made if there is one, otherwise auto-generated),
// both originals and their names. The sprite hosts are stood in for by local pictures.
async function openQuizMaker(page: Page, isMobile: boolean, preset: RegExp = /^TikTok/) {
  await page.getByRole('button', { name: preset }).click();
  if (isMobile) await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap();
  else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}
const project = (page: Page) => page.evaluate(() => (window as any).__fw.app.getState().project);
const allClips = (p: any) => p.tracks.flatMap((t: any) => t.clips.map((c: any) => ({ ...c, track: t.name })));
const seekTo = (page: Page, t: number) => page.evaluate((tt) => { (window as any).__fwPlayer.seek(tt); }, t);
const shot = async (page: Page, name: string) => { fs.mkdirSync('test-results', { recursive: true }); await page.locator('.stage canvas').first().screenshot({ path: `test-results/${name}.png` }); };
const name = (id: number) => FX.names[String(id)];

test('guess the fusion: fetch by number, fan-made first then auto-generated, names and pictures, built and drawn crisp', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  const asked = await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('GUESS THE FUSION!');
  // Two boxes, Head # and Body #, and a Fetch button.
  await expect(page.getByLabel('Round 1 Head # Pokédex number')).toBeVisible();
  await expect(page.getByLabel('Round 1 Body # Pokédex number')).toBeVisible();
  // 6 + 3 = 9 → a fan-made sprite exists; 4 + 5 = 9 too. Use 6 and 4 (10, none) for the fallback afterwards.
  await page.getByLabel('Round 1 Head # Pokédex number').fill('6');
  await page.getByLabel('Round 1 Body # Pokédex number').fill('3');
  expect(hasFanSprite(6, 3)).toBe(true);
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByText('Fan-made fusion sprite.')).toBeVisible();
  await expect(page.getByLabel('Round 1 reveal note')).toHaveValue(`${name(6)} + ${name(3)}`);
  expect(asked).toContain(`${DO}/custom/6.3.png`);
  expect(asked.some((u) => u.endsWith('/generated/6.3.png') || u.includes('gitlab.com'))).toBe(false); // the other sources weren't needed
  // A pairing with no fan-made sprite falls back to the auto-generated one.
  await page.getByRole('button', { name: 'Add a round' }).click();
  await page.getByLabel('Round 2 Head # Pokédex number').fill('6');
  await page.getByLabel('Round 2 Body # Pokédex number').fill('4');
  expect(hasFanSprite(6, 4)).toBe(false);
  await page.getByRole('button', { name: 'Fetch round 2 from the Pokédex' }).click();
  await expect(page.getByText('Auto-generated fusion sprite (no fan-made one for this pair).')).toBeVisible({ timeout: 30_000 });
  expect(asked).toContain(`${DO}/custom/6.4.png`);
  expect(asked).toContain(`${DO}/generated/6.4.png`);
  expect(asked.some((u) => u.endsWith('/official-artwork/6.png'))).toBe(true);
  // Typing a number outside 1–251 is explained, and so is the same Pokémon twice.
  await page.getByRole('button', { name: 'Add a round' }).click();
  await page.getByLabel('Round 3 Head # Pokédex number').fill('300');
  await page.getByLabel('Round 3 Body # Pokédex number').fill('4');
  await page.getByRole('button', { name: 'Fetch round 3 from the Pokédex' }).click();
  await expect(page.locator('.toast', { hasText: /1 to 251/ })).toBeVisible();
  await page.getByLabel('Round 3 Head # Pokédex number').fill('4');
  await page.getByRole('button', { name: 'Fetch round 3 from the Pokédex' }).click();
  await expect(page.locator('.toast', { hasText: /two different Pokémon/ })).toBeVisible();
  await page.getByRole('button', { name: 'Remove round 3' }).click();
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 60_000 });
  const p = await project(page);
  expect(p.quiz.kind).toBe('fusion');
  const clips = allClips(p);
  const fusion = clips.filter((c: any) => c.name === 'Fusion');
  expect(fusion).toHaveLength(2);
  expect(fusion.every((c: any) => c.crisp === true)).toBe(true); // pixel art is drawn with hard edges
  // The two originals and both names are in the video.
  expect(clips.filter((c: any) => c.name === 'Head Pokémon')).toHaveLength(2);
  expect(clips.filter((c: any) => c.name === 'Body Pokémon')).toHaveLength(2);
  const names = clips.filter((c: any) => c.name === 'Names').map((c: any) => c.text.content);
  expect(names).toEqual([`${name(6)} + ${name(3)}`, `${name(6)} + ${name(4)}`]);
  expect(clips.filter((c: any) => c.name === 'Plus')).toHaveLength(2);
  // Question frame, then the reveal frame.
  const q = p.quiz.roundStarts[0];
  await seekTo(page, q + 1 + 2);
  await shot(page, 'fusion-question');
  await seekTo(page, q + 1 + 5 + 1.6);
  await shot(page, 'fusion-reveal');
});

test('guess the fusion: fill N rounds picks random pairs from Gen 1 and 2 and fetches them all', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await expect(page.getByLabel('Generation', { exact: true })).toHaveCount(0); // fusions are always Gen 1 & 2
  await expect(page.getByText('Gen 1 & 2 (#1–251)')).toBeVisible();
  await page.getByLabel('How many rounds', { exact: true }).selectOption('4');
  await page.getByRole('button', { name: 'Fill 4 rounds' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(12, { timeout: 60_000 });
  for (let i = 1; i <= 4; i++) {
    const h = Number(await page.getByLabel(`Round ${i} Head # Pokédex number`).inputValue());
    const b = Number(await page.getByLabel(`Round ${i} Body # Pokédex number`).inputValue());
    expect(h).toBeGreaterThanOrEqual(1); expect(h).toBeLessThanOrEqual(251);
    expect(b).toBeGreaterThanOrEqual(1); expect(b).toBeLessThanOrEqual(251);
    expect(h).not.toBe(b);
    await expect(page.getByLabel(`Round ${i} reveal note`)).toHaveValue(/ \+ /);
  }
  await page.getByRole('button', { name: /Add 4 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 4 quiz rounds/ })).toBeVisible({ timeout: 60_000 });
  // Those pairings are remembered (as head × 1000 + body), so "skip ones I've used" leaves them out next time.
  await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await expect(page.getByText('4 fusions used')).toBeVisible();
});

test('guess the fusion: wide (YouTube) layout keeps everything on screen, and the card slides up mid-reveal', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false, /^YouTube 1920/);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await page.getByLabel('Round 1 Head # Pokédex number').fill('6');
  await page.getByLabel('Round 1 Body # Pokédex number').fill('143');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(3, { timeout: 30_000 });
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const p = await project(page);
  const q = p.quiz.roundStarts[0];
  await seekTo(page, q + 1 + 2);
  await shot(page, 'fusion-wide-question');
  await seekTo(page, q + 1 + 5 + 0.25);
  await shot(page, 'fusion-wide-moving');
  await seekTo(page, q + 1 + 5 + 1.6);
  await shot(page, 'fusion-wide-reveal');
});

test('guess the fusion: your own pictures work too (no numbers needed)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(90_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await expect(page.getByRole('button', { name: /Add \d* ?rounds? to the video/ })).toBeDisabled();
  await page.getByLabel('Round 1 fusion file').setInputFiles('tests/fixtures/fusion-custom.png');
  await expect(page.getByText('Your own picture.')).toBeVisible();
  await page.getByLabel('Round 1 reveal note').fill('Pikachu + Gengar');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const clips = allClips(await project(page));
  expect(clips.filter((c: any) => c.name === 'Fusion')).toHaveLength(1);
  expect(clips.filter((c: any) => c.name === 'Names').map((c: any) => c.text.content)).toEqual(['Pikachu + Gengar']);
  expect(clips.some((c: any) => c.name === 'Head Pokémon')).toBe(false);
});

test('guess the fusion: exports cleanly (no cross-site picture errors) with music and sounds on', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'long desktop export');
  test.setTimeout(240_000);
  await fakeHosts(page);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
  await page.getByLabel('Round 1 Head # Pokédex number').fill('25');
  await page.getByLabel('Round 1 Body # Pokédex number').fill('94');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(3, { timeout: 30_000 });
  await page.getByRole('radio', { name: 'Retro 8-Bit' }).click();
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'MP4', exact: true }).click();
  await page.locator('.dialog footer .btn.primary').click();
  const save = page.getByRole('button', { name: /Save .*\.mp4/ });
  await expect(save).toBeVisible({ timeout: 200_000 });
  const [d] = await Promise.all([page.waitForEvent('download'), save.click()]);
  const out = info.outputPath('fusion.mp4');
  await d.saveAs(out);
  expect(fs.statSync(out).size).toBeGreaterThan(20_000);
  expect(errors.filter((e) => /taint|cross-origin|CORS|SecurityError/i.test(e))).toEqual([]);
  // A frame from the reveal, for the record.
  const { execFileSync } = await import('node:child_process');
  const png = info.outputPath('fusion-export-reveal.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '10.6', '-i', out, '-frames:v', '1', png]);
  fs.mkdirSync('test-results', { recursive: true });
  fs.copyFileSync(png, 'test-results/fusion-export-reveal.png');
});

const openFusion = async (page: Page) => {
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the fusion' }).click();
};
const fetchOne = async (page: Page, head: string, body: string) => {
  await page.getByLabel('Round 1 Head # Pokédex number').fill(head);
  await page.getByLabel('Round 1 Body # Pokédex number').fill(body);
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
};

test('guess the fusion: sources are tried in order — custom, generated, then GitLab', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(90_000);
  // 10 + 20: no fan-made or generated picture (both 404), so the GitLab copy is used.
  const asked = await fakeHosts(page, { fusion: (_h, _b, via) => (via === 'gitlab' ? 'ok' : 'missing') });
  await openFusion(page);
  await fetchOne(page, '10', '20');
  await expect(page.getByText('Fan-made fusion sprite (from the backup source).')).toBeVisible({ timeout: 30_000 });
  const sprites = asked.filter((u) => /\/10\.20\.png$/.test(u));
  expect(sprites).toEqual([`${DO}/custom/10.20.png`, `${DO}/generated/10.20.png`, `${GITLAB}/10.20.png`]); // in order, once each
  await expect(page.locator('.shiny-slot img')).toHaveCount(3);
});

test('guess the fusion: if the bytes can’t be fetched it loads the picture through an image element instead', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(90_000);
  // The first request for each address is dropped (what a plain fetch sees); the second (the <img> request) is answered.
  const asked = await fakeHosts(page, { fusion: (_h, _b, via, nth) => (via === 'custom' ? (nth === 1 ? 'abort' : 'ok') : 'missing') });
  await openFusion(page);
  await fetchOne(page, '30', '31');
  await expect(page.getByText('Fan-made fusion sprite.')).toBeVisible({ timeout: 30_000 });
  expect(asked.filter((u) => u === `${DO}/custom/30.31.png`)).toHaveLength(2); // fetch, then image
  expect(asked.some((u) => u.includes('/generated/'))).toBe(false); // it didn't need the next source
  // The picture is a real local file by now: the round builds and draws without trouble.
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const fusion = allClips(await project(page)).filter((c: any) => c.name === 'Fusion');
  expect(fusion).toHaveLength(1);
});

test('guess the fusion: Fill N rounds quietly swaps in a new random pair when one won’t load', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  // The first three different pairings asked for have no picture anywhere; every other pairing is fine.
  const bad = new Set<string>();
  let good = false;
  const rule: FusionRule = (h, b) => {
    const k = `${h}.${b}`;
    if (bad.has(k)) return 'missing';
    if (bad.size < 3) { bad.add(k); return 'missing'; }
    good = true;
    return 'ok';
  };
  const asked = await fakeHosts(page, { fusion: rule });
  await openFusion(page);
  await page.getByLabel('How many rounds', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Fill 2 rounds' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(6, { timeout: 60_000 });
  expect(good).toBe(true);
  await expect(page.locator('.toast', { hasText: /couldn’t load|Couldn’t get/i })).toHaveCount(0); // no error was shown
  // Neither visible pair is one of the failed ones, and the failed ones were really tried.
  expect(bad.size).toBe(3);
  for (let i = 1; i <= 2; i++) {
    const k = `${await page.getByLabel(`Round ${i} Head # Pokédex number`).inputValue()}.${await page.getByLabel(`Round ${i} Body # Pokédex number`).inputValue()}`;
    expect(bad.has(k)).toBe(false);
  }
  const customPairs = new Set(asked.filter((u) => u.startsWith(`${DO}/custom/`)).map((u) => u.split('/').pop()));
  expect(customPairs.size).toBe(5); // 3 that failed + the 2 that worked
  // The finished video still has both rounds.
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 60_000 });
});

test('guess the fusion: Fill N rounds gives up politely after 15 retries, and a typed Fetch does not retry', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  const asked = await fakeHosts(page, { fusion: () => 'missing' });
  await openFusion(page);
  await page.getByLabel('How many rounds', { exact: true }).selectOption('1');
  await page.getByRole('button', { name: 'Fill 1 round' }).click();
  await expect(page.locator('.toast', { hasText: /Round 1: couldn’t load a fusion picture/ })).toBeVisible({ timeout: 60_000 });
  const tried = new Set(asked.filter((u) => u.startsWith(`${DO}/custom/`)));
  expect(tried.size).toBe(16); // the first pair + 15 retries, all different
  // Typing the numbers yourself and tapping Fetch is a single try with a plain message.
  asked.length = 0;
  await fetchOne(page, '1', '2');
  await expect(page.locator('.toast', { hasText: /Couldn’t get a fusion picture for #1 \+ #2/ })).toBeVisible();
  expect(asked.filter((u) => u.startsWith(`${DO}/custom/`))).toHaveLength(1);
});

test('guess the fusion: when the sprite sites are blocked, it says so (with reasons) and stops after 3 pairs instead of 16', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  const asked = await fakeHosts(page, { fusion: () => 'abort', helper: 'abort' }); // every request to the sprite sites (and the helper) fails outright
  await openFusion(page);
  await page.getByLabel('How many rounds', { exact: true }).selectOption('1');
  await page.getByRole('button', { name: 'Fill 1 round' }).click();
  const toast = page.locator('.toast', { hasText: /Round 1: couldn’t load a fusion picture/ });
  await expect(toast).toBeVisible({ timeout: 60_000 });
  await expect(toast).toContainText('fan-made: couldn’t be reached');
  await expect(toast).toContainText('generated: couldn’t be reached');
  await expect(toast).toContainText('GitLab: couldn’t be reached');
  const pairs = new Set(asked.filter((u) => u.startsWith(`${DO}/custom/`)).map((u) => u.split('/').pop()));
  expect(pairs.size).toBe(3);
});

test('guess the fusion: a site that shows pictures but won’t let the app copy them is handled by the image helper (and the tick-box turns that off)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop flow');
  test.setTimeout(120_000);
  // Every direct request to the sprite sites fails (what a missing cross-site permission looks like); the helper works.
  const asked = await fakeHosts(page, { fusion: () => 'abort' });
  await openFusion(page);
  await fetchOne(page, '6', '143');
  await expect(page.getByText(/Fan-made fusion sprite\. Loaded through the image helper\./)).toBeVisible({ timeout: 30_000 });
  const helperAsks = asked.filter((u) => u.startsWith('https://wsrv.nl/'));
  expect(helperAsks).toEqual([`https://wsrv.nl/?url=${encodeURIComponent(`${DO}/custom/6.143.png`)}&output=png`]); // only the public sprite address, once
  await expect(page.locator('.shiny-slot img')).toHaveCount(3);
  // Fill N rounds works through it too.
  await page.getByLabel('How many rounds', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Fill 2 rounds' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(6, { timeout: 60_000 });
  // Switch the helper off: the same blocked sites now give a plain, specific error.
  await page.getByLabel('Use the image helper if a sprite site blocks direct loading').uncheck();
  asked.length = 0;
  await fetchOne(page, '7', '8');
  await expect(page.locator('.toast', { hasText: /Couldn’t get a fusion picture for #7 \+ #8 — fan-made: couldn’t be reached/ })).toBeVisible();
  expect(asked.some((u) => u.startsWith('https://wsrv.nl/'))).toBe(false);
});
