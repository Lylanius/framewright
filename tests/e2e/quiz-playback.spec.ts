import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const f = (n: string) => path.resolve('tests/fixtures', n);

async function openQuizMaker(page: Page, isMobile: boolean, fromHome = true) {
  if (fromHome) await page.getByRole('button', { name: /^TikTok/ }).click();
  if (isMobile) {
    await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap().catch(async () => {
      await page.locator('.mobile-tabs').getByRole('button', { name: /More|Tools/ }).first().tap();
      await page.getByRole('button', { name: 'Templates' }).first().tap();
    });
  } else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}

// A quiz is pictures, shapes and short sound effects (a tick every second).
// Playback must run at real speed, not stop at every tick.
test('quiz preview plays smoothly through the ticking', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1000);
  const t0 = await page.evaluate(() => (window as any).__fw.time.getState().time);
  const wall0 = Date.now();
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(5000);
  const t1 = await page.evaluate(() => (window as any).__fw.time.getState().time);
  const wall = (Date.now() - wall0) / 1000;
  const stats = await page.evaluate(() => ({ ...(window as any).__fwPlayer.stats }));
  console.log('quiz playback', { advanced: t1 - t0, wall, holds: stats.holds });
  // Within ~10% of real time (the old behaviour lost about a second at every tick).
  expect(t1 - t0).toBeGreaterThan(wall * 0.85);
});

test('quiz maker shows a live preview of the chosen options', async ({ page, isMobile }) => {
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  const canvas = page.getByRole('img', { name: 'Quiz preview' });
  await expect(canvas).toBeVisible();
  const colourAt = () => canvas.evaluate((c: HTMLCanvasElement) => Array.from(c.getContext('2d')!.getImageData(8, 8, 1, 1).data.slice(0, 3)));
  await page.waitForTimeout(400);
  const red = await colourAt();
  expect(red[0]).toBeGreaterThan(150); // default red background
  // Changing the background colour shows up in the preview.
  await page.getByLabel('Background colour').fill('#1060e0');
  await page.waitForTimeout(400);
  const blue = await colourAt();
  expect(blue[2]).toBeGreaterThan(blue[0]);
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(path.resolve('tests/fixtures/creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByRole('button', { name: 'Answer', exact: true }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/quiz-preview-${isMobile ? 'phone' : 'desktop'}.png` });
});

test('zoomed-in question: choose the exact close-up in the editor, then it zooms out at the reveal', async ({ page, isMobile }, info) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByLabel('Start with an intro').uncheck();
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  // Open the close-up editor for round 1.
  await page.getByRole('button', { name: 'Choose close-up for round 1' }).click();
  const stage = page.getByRole('slider', { name: 'Close-up position' });
  await expect(stage).toBeVisible();
  const before = await stage.getAttribute('aria-valuetext');
  console.log('suggested', before);
  // Set this round's zoom to 5×, then drag the circle to the lower-left of the picture.
  const zoomInput = page.locator('.zoom-side input[type=number]');
  await zoomInput.fill('5');
  await zoomInput.press('Enter');
  await expect(stage).toHaveAttribute('aria-valuetext', /5\.0 times zoom/);
  const win = page.locator('.zoom-window');
  const w = (await win.boundingBox())!, s = (await stage.boundingBox())!;
  const tx = s.x + s.width * 0.3, ty = s.y + s.height * 0.72;
  if (isMobile) {
    // Tapping outside the circle moves it there.
    await page.mouse.click(tx, ty);
  } else {
    await page.mouse.move(w.x + w.width / 2, w.y + w.height / 2);
    await page.mouse.down();
    await page.mouse.move(tx, ty, { steps: 8 });
    await page.mouse.up();
  }
  const after = (await stage.getAttribute('aria-valuetext'))!;
  expect(after).not.toBe(before);
  const [ax, ay] = after.match(/(\d+)% across, (\d+)% down/)!.slice(1).map(Number);
  expect(ax).toBeLessThan(45);
  expect(ay).toBeGreaterThan(55);
  await expect(page.getByRole('img', { name: 'Close-up preview' })).toBeVisible();
  await page.screenshot({ path: info.outputPath(`zoom-editor-${isMobile ? 'phone' : 'desktop'}.png`) });
  await page.getByRole('button', { name: 'Use this close-up' }).click();
  await expect(stage).toHaveCount(0);
  // The quiz maker is still open (Escape/closing the editor must not close it), badge shows 5×.
  await expect(page.locator('.zoom-badge')).toHaveText('5.0×');
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const clip = await page.evaluate(() => {
    const p = (window as any).__fw.app.getState().project;
    const c = p.tracks.flatMap((t: any) => t.clips).find((x: any) => x.kind === 'image');
    return { crop: c.transform.crop, masks: c.masks.length, keys: Object.keys(c.keyframes) };
  });
  expect(clip.masks).toBe(1);
  // creature.png is square: a 5× close-up is a fifth of the picture, centred where we dragged it.
  expect(1 - clip.crop.left - clip.crop.right).toBeCloseTo(0.2, 2);
  expect(clip.crop.left + 0.1).toBeCloseTo(ax / 100, 1);
  expect(clip.crop.top + 0.1).toBeCloseTo(ay / 100, 1);
  expect(clip.keys).toEqual(expect.arrayContaining(['scale', 'crop.left', 'crop.top']));
});

test('Escape closes only the close-up editor, not the quiz maker', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByRole('button', { name: 'Choose close-up for round 1' }).click();
  await expect(page.getByRole('dialog', { name: /Close-up for round 1/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: /Close-up for round 1/ })).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Quiz maker' })).toBeVisible();
});

test('record your own intro shout and add the sting', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await expect(page.getByLabel('Quiz title')).toHaveValue("WHO'S THAT\nPOKÉMON?");
  await expect(page.getByRole('radio', { name: 'Boom' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Sting' }).click();
  // The test browser's fake microphone plays a beep.
  await page.getByRole('button', { name: 'Record your voice' }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await expect(page.getByText('Intro voice (recorded).wav')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Hear your intro voice' })).toBeVisible();
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: 'Hear your intro voice' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/quiz-voice-${isMobile ? 'phone' : 'desktop'}.png` });
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const names = await page.evaluate(() => (window as any).__fw.app.getState().project.tracks.flatMap((t: any) => t.clips.map((c: any) => c.name)));
  expect(names.some((n: string) => /Mystery sting/.test(n))).toBe(true);
  expect(names.some((n: string) => /Intro voice/.test(n))).toBe(true);
  expect(names.some((n: string) => /Boom/.test(n))).toBe(false);
});

test('the first round number can be cleared and retyped', async ({ page, isMobile }) => {
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  const box = page.getByLabel('First round number');
  await box.click();
  await box.press('End');
  await box.press('Backspace');
  await expect(box).toHaveValue('');
  await box.pressSequentially('27');
  await expect(box).toHaveValue('27');
  await box.fill('');
  await box.blur();
  await expect(box).toHaveValue('27'); // left empty: keeps the last number
});

test('a quiz video opens on the title card, so that is its cover', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => { (window as any).__fw.time.getState().setTime(0); (window as any).__fw.app.getState().player?.seek(0); });
  await page.waitForTimeout(1200);
  const canvas = page.locator('.preview canvas, canvas.preview-canvas, .stage canvas').first();
  await canvas.screenshot({ path: `test-results/quiz-cover-${isMobile ? 'phone' : 'desktop'}.png` });
  // Title letters are yellow: plenty of yellow in the middle of the very first frame.
  const yellow = await canvas.evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas'); t.width = 90; t.height = 160;
    const x = t.getContext('2d')!; x.drawImage(c, 0, 0, 90, 160);
    const d = x.getImageData(0, 48, 90, 64).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 120) n++;
    return n;
  });
  expect(yellow).toBeGreaterThan(150);
});

test('spot the real shiny: two pictures in, decoys made, four-card quiz out', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  const tag = isMobile ? 'phone' : 'desktop';
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Spot the real shiny' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('SPOT THE\nREAL SHINY!');
  await page.getByLabel('Round 1 normal file').setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 real shiny file').setInputFiles(f('creature-shiny.png'));
  // Both decoys appear by themselves, and the answer letter is shown.
  await expect(page.locator('.shiny-slot img')).toHaveCount(4, { timeout: 20_000 });
  await expect(page.locator('.shiny-answer')).toContainText(/Real shiny is [ABCD]/);
  // 🎲 gives the decoys new colours (the normal and real shiny stay).
  const decoys = () => page.locator('.shiny-slot img').evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
  const before = await decoys();
  await page.getByRole('button', { name: 'New colours for round 1' }).click();
  await expect.poll(async () => { const now = await decoys(); return now[0] === before[0] && now[1] === before[1] && now[2] !== before[2] && now[3] !== before[3]; }, { timeout: 15_000 }).toBe(true);
  await page.locator('.shiny-round').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/shiny-maker-${tag}.png` });
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const info = await page.evaluate(() => {
    const p = (window as any).__fw.app.getState().project;
    const clips = p.tracks.flatMap((t: any) => t.clips);
    return { media: p.media.filter((m: any) => m.kind === 'image').length, sparkles: clips.filter((c: any) => c.shape?.type === 'sparkles').length, green: clips.filter((c: any) => c.text?.background === '#00E676').length, sfx: clips.some((c: any) => /Sparkle/.test(c.name)) };
  });
  expect(info).toEqual({ media: 4, sparkles: 1, green: 1, sfx: true });
  const canvas = page.locator('.preview canvas, canvas.preview-canvas, .stage canvas').first();
  const shot = async (t: number, name: string) => {
    await page.evaluate((time) => { (window as any).__fw.time.getState().setTime(time); (window as any).__fw.app.getState().player?.seek(time); }, t);
    await page.waitForTimeout(1200);
    await page.locator('.toast').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.display = 'none')));
    await canvas.screenshot({ path: `test-results/shiny-${name}-${tag}.png` });
  };
  await shot(0, 'cover');
  await shot(3, 'question');
  await shot(7, 'reveal');
});

test('Templates is the first tool', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^TikTok/ }).click();
  const first = isMobile ? page.locator('.mobile-tabs button').first() : page.locator('.rail button').first();
  await expect(first).toContainText('Templates');
  await page.screenshot({ path: `test-results/tabs-${isMobile ? 'phone' : 'desktop'}.png` });
});

/** Stand in for the Pokédex artwork host: numbered test pictures, served the way GitHub serves them (any site may read them). */
async function fakeDex(page: Page, missing: number[] = []) {
  const asked: string[] = [];
  const pics: Record<string, string> = { '1': 'creature.png', '2': 'creature-shiny.png', '3': 'creature-blue.png', '4': 'creature-pink.png', '25': 'creature.png', 'shiny/25': 'creature-shiny.png' };
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    const url = route.request().url();
    asked.push(url);
    const m = url.match(/official-artwork\/((?:shiny\/)?\d+)\.png$/);
    const n = m ? Number(m[1].replace('shiny/', '')) : 0;
    // Any other number up to 1025: one of the test pictures (shiny ones in the shiny colours).
    const any = n >= 1 && n <= 1025 ? (m![1].startsWith('shiny/') ? 'creature-shiny.png' : ['creature.png', 'creature-blue.png', 'creature-pink.png'][n % 3]) : undefined;
    const file = m && !missing.includes(n) ? pics[m[1]] ?? any : undefined;
    if (!file) return route.fulfill({ status: 404, body: '404: Not Found', headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 200, path: f(file), headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' } });
  });
  return asked;
}

test('odd one out: Pokédex numbers fill the four cards, reveal note shows on the winner, export-safe', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  const tag = isMobile ? 'phone' : 'desktop';
  const asked = await fakeDex(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Odd one out' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('ODD ONE OUT!');
  // Opens straight on the grid: no intro unless you tick it.
  await expect(page.getByLabel('Start with an intro')).not.toBeChecked();
  // Slot names, with the odd one out marked green.
  await expect(page.locator('.shiny-name')).toHaveText(['Odd one out', 'Match 1', 'Match 2', 'Match 3']);
  await expect(page.locator('.shiny-name.real')).toHaveText('Odd one out');
  // A bad number is caught before anything is fetched.
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.toast', { hasText: 'Type at least one Pokédex number' })).toBeVisible();
  await page.getByLabel('Round 1 Odd Pokédex number').fill('#');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.toast', { hasText: 'isn’t a Pokédex number' })).toBeVisible();
  expect(asked).toHaveLength(0);
  await page.getByLabel('Round 1 Odd Pokédex number').fill('1');
  await page.getByLabel('Round 1 Match 1 Pokédex number').fill('2');
  await page.getByLabel('Round 1 Match 2 Pokédex number').fill('3');
  await page.getByLabel('Round 1 Match 3 Pokédex number').fill('4');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(4, { timeout: 20_000 });
  expect(asked.map((u) => u.replace(/.*official-artwork\//, '')).sort()).toEqual(['1.png', '2.png', '3.png', '4.png']);
  // Pictures are local copies now (blob: addresses), not links to the website.
  expect(await page.locator('.shiny-slot img').evaluateAll((els) => els.every((e) => (e as HTMLImageElement).src.startsWith('blob:')))).toBe(true);
  await expect(page.locator('.shiny-answer')).toContainText(/Odd one out is [ABCD]/);
  const letter = (await page.locator('.shiny-answer b').textContent())!;
  await page.getByLabel('Round 1 reveal note').fill('Friendship evolution');
  await page.locator('.shiny-round').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/odd-maker-${tag}.png` });
  // Shuffle moves the odd one out to another letter (try a few times — it can land on the same one).
  let moved = false;
  for (let n = 0; n < 8 && !moved; n++) {
    await page.getByRole('button', { name: 'Shuffle round 1' }).click();
    moved = (await page.locator('.shiny-answer b').textContent()) !== letter;
  }
  expect(moved).toBe(true);
  const winner = (await page.locator('.shiny-answer b').textContent())!;
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const info = await page.evaluate(() => {
    const p = (window as any).__fw.app.getState().project;
    const clips = p.tracks.flatMap((t: any) => t.clips);
    return {
      images: p.media.filter((m: any) => m.kind === 'image').length,
      note: clips.find((c: any) => c.name === 'Reveal note')?.text?.content,
      green: clips.find((c: any) => c.text?.background === '#00E676')?.text?.content,
      sparkles: clips.filter((c: any) => c.shape?.type === 'sparkles').length,
      title: clips.find((c: any) => c.text?.content === 'ODD ONE OUT!') ? true : false,
    };
  });
  expect(info).toEqual({ images: 4, note: 'Friendship evolution', green: winner, sparkles: 0, title: true });
  const canvas = page.locator('.preview canvas, canvas.preview-canvas, .stage canvas').first();
  const shot = async (t: number, name: string) => {
    await page.evaluate((time) => { (window as any).__fw.time.getState().setTime(time); (window as any).__fw.app.getState().player?.seek(time); }, t);
    await page.waitForTimeout(1200);
    await page.locator('.toast').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.display = 'none')));
    await canvas.screenshot({ path: `test-results/odd-${name}-${tag}.png` });
  };
  await shot(0, 'cover');
  // The very first frame already shows the four cards (white) and their yellow letter badges.
  const first = await canvas.evaluate((c: HTMLCanvasElement) => {
    const t = document.createElement('canvas'); t.width = 90; t.height = 160;
    const x = t.getContext('2d')!; x.drawImage(c, 0, 0, 90, 160);
    const d = x.getImageData(0, 0, 90, 160).data; let white = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 225 && d[i + 2] > 225) white++;
    return white;
  });
  expect(first).toBeGreaterThan(1500);
  await shot(7, 'reveal');
  // The picture can be read back (a canvas holding another website's picture would refuse) — so exporting works.
  const readable = await canvas.evaluate((c: HTMLCanvasElement) => { try { return c.toDataURL('image/png').length > 1000; } catch { return false; } });
  expect(readable).toBe(true);
});

test('spot the shiny: one Pokédex number fetches the normal and the shiny, then makes decoys', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  const asked = await fakeDex(page, [9999]);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Spot the real shiny' }).click();
  // A number with no artwork says so.
  await page.getByLabel('Round 1 Pokédex number').fill('9999');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.toast', { hasText: 'no artwork for Pokédex #9999' })).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Round 1 Pokédex number').fill('25');
  await page.getByLabel('Round 1 Pokédex number').press('Enter');
  await expect(page.locator('.shiny-slot img')).toHaveCount(4, { timeout: 20_000 });
  expect(asked.filter((u) => /\/25\.png$/.test(u)).map((u) => u.replace(/.*official-artwork\//, '')).sort()).toEqual(['25.png', 'shiny/25.png']);
  await expect(page.locator('.shiny-answer')).toContainText(/Real shiny is [ABCD]/);
  await expect(page.getByRole('button', { name: 'New colours for round 1' })).toBeVisible();
  await page.locator('.shiny-round').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/shiny-dex-${isMobile ? 'phone' : 'desktop'}.png` });
});

const quizInfo = (page: Page) => page.evaluate(() => {
  const p = (window as any).__fw.app.getState().project;
  const clips = p.tracks.flatMap((t: any) => t.clips);
  return {
    images: clips.filter((c: any) => c.kind === 'image' && !String(c.name).startsWith('Cover')).length,
    names: clips.map((c: any) => c.name as string),
    texts: clips.map((c: any) => c.text?.content).filter(Boolean) as string[],
    green: clips.find((c: any) => c.text?.background === '#00E676')?.text?.content as string | undefined,
  };
});

test('spot the fake shiny: three real shinies and a made-up recolour, by Pokédex number', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  const tag = isMobile ? 'phone' : 'desktop';
  const asked = await fakeDex(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Spot the fake shiny' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('SPOT THE\nFAKE SHINY!');
  await expect(page.getByLabel('Start with an intro')).not.toBeChecked();
  await expect(page.locator('.shiny-name')).toHaveText(['Fake', 'Shiny 1', 'Shiny 2', 'Shiny 3']);
  await page.getByLabel('Round 1 Fake Pokédex number').fill('1');
  await page.getByLabel('Round 1 Shiny 1 Pokédex number').fill('2');
  await page.getByLabel('Round 1 Shiny 2 Pokédex number').fill('3');
  await page.getByLabel('Round 1 Shiny 3 Pokédex number').fill('4');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(4, { timeout: 20_000 });
  // The three real ones in their shiny colours; the fake's Pokémon fetched in both, to make a recolour that isn't its real shiny.
  expect(asked.map((u) => u.replace(/.*official-artwork\//, '')).sort()).toEqual(['1.png', 'shiny/1.png', 'shiny/2.png', 'shiny/3.png', 'shiny/4.png']);
  await expect(page.locator('.shiny-answer')).toContainText(/Fake is [ABCD]/);
  await expect(page.getByRole('button', { name: 'New fake for round 1' })).toBeVisible();
  await page.locator('.shiny-round').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/fake-maker-${tag}.png` });
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const info = await quizInfo(page);
  expect(info.images).toBe(4);
  expect(info.names).toContain('Fake glow');
  expect(info.texts).toContain('Round 1 · One of these is a fan recolour');
});

test('detail detective: one Pokédex number, three copies with a mistake each, circled at the reveal', async ({ page, isMobile }) => {
  test.setTimeout(150_000);
  const tag = isMobile ? 'phone' : 'desktop';
  await fakeDex(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Detail detective' }).click();
  await expect(page.getByLabel('Quiz title')).toHaveValue('DETAIL\nDETECTIVE!');
  await expect(page.locator('.shiny-name')).toHaveText(['Real', 'Edit 1', 'Edit 2', 'Edit 3']);
  await page.getByLabel('Round 1 Pokédex number').fill('25');
  await page.getByRole('button', { name: 'Fetch round 1 from the Pokédex' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(4, { timeout: 30_000 });
  await expect(page.locator('.shiny-answer')).toContainText(/Real one is [ABCD]/);
  // The three edits differ from the real one and from each other.
  const srcs = await page.locator('.shiny-slot img').evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
  expect(new Set(srcs).size).toBe(4);
  await page.getByLabel('Round 1 reveal note').fill('The real one');
  await page.locator('.shiny-round').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/detail-maker-${tag}.png` });
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const info = await quizInfo(page);
  expect(info.names.filter((n) => n.startsWith('Mistake'))).toHaveLength(3);
  expect(info.names).toContain('Real one glow');
  const canvas = page.locator('.preview canvas, canvas.preview-canvas, .stage canvas').first();
  for (const [t, name] of [[0, 'question'], [7, 'reveal']] as const) {
    await page.evaluate((time) => { (window as any).__fw.time.getState().setTime(time); (window as any).__fw.app.getState().player?.seek(time); }, t);
    await page.waitForTimeout(1200);
    await page.locator('.toast').evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.display = 'none')));
    await canvas.screenshot({ path: `test-results/detail-${name}-${tag}.png` });
  }
});

test('fill a video of shiny rounds from a generation, then carry on without repeats', async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  const asked = await fakeDex(page);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Spot the real shiny' }).click();
  await page.getByLabel('Generation', { exact: true }).selectOption('2');
  await page.getByLabel('How many rounds', { exact: true }).selectOption('3');
  await page.getByLabel('Order', { exact: true }).selectOption('dex');
  await page.getByRole('button', { name: 'Fill 3 rounds' }).click();
  await expect(page.locator('.shiny-round')).toHaveCount(3);
  await expect(page.locator('.shiny-slot img')).toHaveCount(12, { timeout: 60_000 });
  expect(asked.map((u) => u.replace(/.*official-artwork\//, '')).sort()).toEqual(['152.png', '153.png', '154.png', 'shiny/152.png', 'shiny/153.png', 'shiny/154.png']);
  await expect(page.getByLabel('Round 3 Pokédex number')).toHaveValue('154');
  await page.screenshot({ path: `test-results/genfill-${isMobile ? 'phone' : 'desktop'}.png` });
  await page.getByRole('button', { name: /Add 3 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 3 quiz rounds/ })).toBeVisible({ timeout: 90_000 });
  // Next video: the used ones are skipped.
  await openQuizMaker(page, isMobile, false);
  await page.getByRole('radio', { name: 'Spot the real shiny' }).click();
  await expect(page.locator('.gen-fill')).toContainText('3 used');
  await page.getByLabel('Generation', { exact: true }).selectOption('2');
  await page.getByLabel('How many rounds', { exact: true }).selectOption('2');
  await page.getByLabel('Order', { exact: true }).selectOption('dex');
  asked.length = 0;
  await page.getByRole('button', { name: 'Fill 2 rounds' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  expect(asked.map((u) => u.replace(/.*official-artwork\//, '')).filter((u) => !u.startsWith('shiny')).sort()).toEqual(['155.png', '156.png']);
});
