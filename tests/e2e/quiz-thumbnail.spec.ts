import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// "Save 16:9 Thumbnail": a 1920×1080 PNG of the round being previewed.
const f = (n: string) => path.resolve('tests/fixtures', n);

async function openQuizMaker(page: Page, isMobile: boolean) {
  await page.getByRole('button', { name: /^TikTok/ }).click();
  if (isMobile) await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap();
  else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}

/** PNG width/height live in the IHDR chunk. */
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

for (const [label, kind] of [['spot the real shiny', 'Spot the real shiny'], ['odd one out', 'Odd one out'], ['spot the fake shiny', 'Spot the fake shiny']] as const) {
  test(`thumbnail (${label}): saves a 1920×1080 PNG`, async ({ page, isMobile }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await openQuizMaker(page, isMobile);
    await page.getByRole('radio', { name: kind }).click();
    const save = page.getByRole('button', { name: 'Save 16:9 Thumbnail' });
    await expect(save).toBeVisible();
    // Not all four pictures picked yet → a friendly message, no file.
    await save.click();
    await expect(page.locator('.toast', { hasText: /Pick all four pictures/ })).toBeVisible();
    // Give round 1 its four pictures.
    const inputs = page.locator('.shiny-round').first().locator('input[type=file]');
    await page.getByRole('button', { name: 'Add a round' }).click(); // a second round, still empty
    const files = ['creature.png', 'creature-blue.png', 'creature-pink.png', 'creature-shiny.png'].map(f);
    await expect(inputs).toHaveCount(4);
    for (let i = 0; i < 4; i++) await inputs.nth(i).setInputFiles(files[i]);
    await expect(page.locator('.shiny-round').first().locator('img')).toHaveCount(4);
    const [dl] = await Promise.all([page.waitForEvent('download'), save.click()]);
    expect(dl.suggestedFilename()).toMatch(/thumbnail-1920x1080\.png$/);
    const out = test.info().outputPath(`thumb-${kind.replace(/\W+/g, '-')}.png`);
    await dl.saveAs(out);
    const buf = fs.readFileSync(out);
    expect(pngSize(buf)).toEqual({ w: 1920, h: 1080 });
    fs.mkdirSync('test-results', { recursive: true });
    fs.copyFileSync(out, `test-results/thumbnail-${kind.replace(/\W+/g, '-')}.png`);
  });
}

test('thumbnail button only shows for the four-picture quizzes', async ({ page, isMobile }) => {
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Who’s that?' }).click();
  await expect(page.getByRole('button', { name: 'Save 16:9 Thumbnail' })).toHaveCount(0);
});
