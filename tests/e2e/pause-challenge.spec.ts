import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Pause Challenge maker, with TCGdex stood in for by local data (no network,
// no card scans in the repo — the fixture pictures are Framewright's own).
test.use({ storageState: { cookies: [], origins: [] } });

const f = (n: string) => path.resolve('tests/fixtures', n);
const NAMES = ['Aerodactyl', 'Articuno', 'Ditto', 'Dragonite', 'Gengar', 'Haunter', 'Hitmonlee', 'Hypno', 'Kabutops', 'Lapras', 'Magneton', 'Moltres'];
const PICS = ['creature.png', 'creature-blue.png', 'creature-pink.png', 'creature-shiny.png', 'photo.png'];

async function fakeTcgdex(page: Page) {
  await page.route('https://api.tcgdex.net/v2/en/sets', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify([{ id: 'base3', name: 'Fossil', cardCount: { total: 62 } }]),
  }));
  await page.route('https://api.tcgdex.net/v2/en/sets/base3', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      cards: NAMES.map((name, i) => ({
        id: `base3-${i + 1}`, localId: String(i + 1), name,
        image: `https://assets.tcgdex.net/en/base/base3/${i + 1}`,
      })),
    }),
  }));
  await page.route('https://assets.tcgdex.net/**', (route) => {
    const n = Number(/base3\/(\d+)\//.exec(route.request().url())?.[1] ?? 1);
    return route.fulfill({ contentType: 'image/png', body: fs.readFileSync(f(PICS[(n - 1) % PICS.length])) });
  });
}

const project = (page: Page) => page.evaluate(() => (window as any).__fw.app.getState().project);
const allClips = (p: any) => p.tracks.flatMap((t: any) => t.clips.map((c: any) => ({ ...c, track: t.name })));

test('pause challenge: proper cards from Home, target jumps, red circle, then onto the timeline', async ({ page, isMobile }, info) => {
  test.setTimeout(240_000);
  await fakeTcgdex(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'New pause challenge' })).toBeVisible();
  await page.screenshot({ path: `test-results/pause-home-${isMobile ? 'phone' : 'desktop'}.png` });
  await page.getByRole('button', { name: 'New pause challenge' }).click();

  const maker = page.getByRole('dialog', { name: 'Pause Challenge maker' });
  await expect(maker).toBeVisible();
  await expect(maker.getByText(/Target:/)).toContainText('Gengar 5/62', { timeout: 30_000 });
  await expect(maker.getByLabel('Hook text')).toHaveValue('PAUSE ON\nGENGAR!');
  await expect(maker.locator('.pause-picture')).toBeVisible();

  // Jump straight to a target appearance in the preview.
  await maker.getByRole('button', { name: /Jump to target appearance 1/ }).click();
  await expect(maker.locator('.pause-picture.target')).toBeVisible();

  // Red circle mode shows the ring over the conveyor.
  await maker.getByRole('radio', { name: /Red circle/ }).click();
  await expect(maker.locator('.pause-red-circle')).toBeVisible();
  await maker.getByRole('button', { name: /Jump to target appearance 1/ }).click();
  await page.evaluate(() => { const el = document.querySelector('.dialog .body'); if (el) el.scrollTop = 0; });
  await page.screenshot({ path: `test-results/pause-maker-circle-${isMobile ? 'phone' : 'desktop'}.png` });

  // Back to rapid cycle and build it.
  await maker.getByRole('radio', { name: /Rapid cycle/ }).click();
  await page.evaluate(() => { const el = document.querySelector('.dialog .body'); if (el) el.scrollTop = 0; });
  await page.screenshot({ path: `test-results/pause-maker-rapid-${isMobile ? 'phone' : 'desktop'}.png` });
  await maker.getByRole('button', { name: 'Add to the video' }).click();
  await expect(page.locator('.toast', { hasText: /Made your pause challenge/ })).toBeVisible({ timeout: 90_000 });
  await expect(maker).toBeHidden();

  const p = await project(page);
  expect([p.settings.width, p.settings.height]).toEqual([1080, 1920]);
  const clips = allClips(p);
  const pictures = clips.filter((c: any) => c.track === 'Pause picture');
  expect(pictures).toHaveLength(60); // 6s, a card every 3 frames at 30fps
  expect(pictures.filter((c: any) => c.name.startsWith('Target'))).toHaveLength(5);
  pictures.forEach((c: any, i: number) => {
    expect(c.start).toBeCloseTo(i * 0.1, 6);
    expect(c.duration).toBeCloseTo(0.1, 6);
  });
  expect(clips.find((c: any) => c.track === 'Pause hook')?.text.content).toContain('GENGAR!');
  expect(Math.max(...clips.map((c: any) => c.start + c.duration))).toBeCloseTo(6, 6);

  // Desktop only: the generated timeline really exports as a 6s, 30fps MP4.
  if (!isMobile) {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'MP4', exact: true }).click();
    await page.locator('.dialog select').first().selectOption({ label: /720p/ } as never).catch(async () => {
      await page.locator('.dialog select').first().selectOption('720');
    });
    await expect(page.locator('.dialog select').nth(2)).not.toHaveText(/Checking/);
    await page.locator('.dialog footer .btn.primary').click();
    const save = page.getByRole('button', { name: /Save .*\.mp4/ });
    await expect(save).toBeVisible({ timeout: 150_000 });
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    const out = info.outputPath('pause-export.mp4');
    await download.saveAs(out);
    const meta = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,nb_read_frames:format=duration', '-of', 'json', out]).toString());
    const v = meta.streams.find((s: any) => s.codec_type === 'video');
    expect([v.width, v.height]).toEqual([720, 1280]);
    expect(v.avg_frame_rate).toBe('30/1');
    expect(Number(v.nb_read_frames)).toBe(180);
    expect(Math.abs(parseFloat(meta.format.duration) - 6)).toBeLessThan(0.2);
    await page.getByRole('button', { name: 'Close' }).click();
  }
});

test('pause challenge: your own pictures in red-circle mode', async ({ page }) => {
  test.setTimeout(120_000);
  await fakeTcgdex(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New pause challenge' }).click();
  const maker = page.getByRole('dialog', { name: 'Pause Challenge maker' });
  await maker.getByRole('radio', { name: 'My own pictures' }).click();
  await maker.locator('input[aria-label="Add your own pictures"]').setInputFiles([
    f('creature.png'), f('creature-blue.png'), f('creature-pink.png'), f('creature-shiny.png'),
  ]);
  await maker.getByRole('button', { name: 'Make creature the target' }).click();
  await maker.getByRole('radio', { name: /Red circle/ }).click();
  await expect(maker.locator('.pause-red-circle')).toBeVisible();
  await maker.getByRole('button', { name: 'Add to the video' }).click();
  await expect(page.locator('.toast', { hasText: /Made your pause challenge/ })).toBeVisible({ timeout: 90_000 });

  const clips = allClips(await project(page));
  const ring = clips.find((c: any) => c.name === 'Red circle');
  expect(ring?.shape.stroke).toBe('#ff2d2d');
  const conveyor = clips.filter((c: any) => c.track.startsWith('Pause conveyor'));
  expect(conveyor.length).toBeGreaterThan(10);
  expect(conveyor.filter((c: any) => c.name.startsWith('Target'))).toHaveLength(5);
  expect(conveyor.every((c: any) => c.keyframes.x?.length === 2)).toBe(true);
});
