import { expect, test } from '@playwright/test';
import path from 'node:path';

const f = (n: string) => path.resolve('tests/fixtures', n);

// The intro sting/boom sits right at the start of the video. Pressing Play from the beginning
// must have it ready and playing in step with the picture, not a few tenths of a second late.
test('intro sound is loaded before Play and plays in step from the first moment', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByRole('button', { name: /^TikTok/ }).click();
  if (isMobile) {
    await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap().catch(async () => {
      await page.locator('.mobile-tabs').getByRole('button', { name: /More|Tools/ }).first().tap();
      await page.getByRole('button', { name: 'Templates' }).first().tap();
    });
  } else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);

  // Paused at the start: the intro sound must already be loading.
  const ready = await page.evaluate(() => {
    const p = (window as any).__fwPlayer;
    const proj = p.project;
    const intro = proj.tracks.flatMap((t: any) => t.clips).filter((c: any) => c.kind === 'audio' && c.start < 0.6);
    return { clips: intro.map((c: any) => ({ name: c.name, start: c.start })), loaded: intro.filter((c: any) => p.elements.get(c.id)?.el.readyState >= 3).length };
  });
  console.log('intro sounds', JSON.stringify(ready));
  expect(ready.clips.length).toBeGreaterThan(0);
  expect(ready.loaded).toBe(ready.clips.length);

  // Press Play: shortly after, the sound is playing and in step with the timeline.
  await page.evaluate(() => { (window as any).__fwPlayer.seek(0); void (window as any).__fwPlayer.play(); });
  await page.waitForTimeout(700);
  const sync = await page.evaluate(() => {
    const p = (window as any).__fwPlayer;
    const t = p.time as number;
    const rows = p.project.tracks.flatMap((tr: any) => tr.clips).filter((c: any) => c.kind === 'audio' && c.start < 0.6 && t < c.start + c.duration).map((c: any) => {
      const e = p.elements.get(c.id);
      return { name: c.name, playing: !!e && !e.el.paused, offBy: e ? Math.abs(e.el.currentTime - (t - c.start)) : 99 };
    });
    return { t, rows };
  });
  console.log('in step', JSON.stringify(sync));
  expect(sync.rows.length).toBeGreaterThan(0);
  for (const r of sync.rows) { expect(r.playing).toBe(true); expect(r.offBy).toBeLessThan(0.12); }
});
