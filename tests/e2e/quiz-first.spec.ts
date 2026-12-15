import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

const f = (n: string) => path.resolve('tests/fixtures', n);

// These tests use the app as it comes: quiz-first mode on (the other test files turn it off).
test.use({ storageState: { cookies: [], origins: [] } });

const tabs = (page: Page, isMobile: boolean) => page.locator(isMobile ? '.mobile-tabs' : '.rail');
const press = async (page: Page, isMobile: boolean, name: string) => {
  const b = tabs(page, isMobile).getByRole('button', { name, exact: true });
  if (isMobile) await b.tap(); else await b.click();
};

test('quiz-first: home leads with a new quiz video, and the quiz maker opens straight away', async ({ page, isMobile }) => {
  const shot = isMobile ? 'phone' : 'desktop';
  await page.goto('/');
  await expect(page.getByRole('checkbox', { name: 'Quiz-first' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'New quiz video' })).toBeVisible();
  // The other video sizes are still there, folded away.
  await expect(page.getByRole('button', { name: /^TikTok/ })).toBeHidden();
  await page.screenshot({ path: `test-results/quizfirst-home-${shot}.png` });
  await page.getByText('Start a different kind of video').click();
  await expect(page.getByRole('button', { name: /^TikTok/ })).toBeVisible();
  await page.getByText('Start a different kind of video').click();

  await page.getByRole('button', { name: 'New quiz video' }).click();
  const maker = page.getByRole('dialog', { name: 'Quiz maker' });
  await expect(maker).toBeVisible();
  const p = await page.evaluate(() => (window as any).__fw.app.getState().project);
  expect([p.settings.width, p.settings.height]).toEqual([1080, 1920]);
  expect(p.name).toMatch(/^Quiz · /);

  // Build one round to show the whole path works in this mode.
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  await expect(maker).toBeHidden();

  // Only the quiz tools show; everything else is one tap away.
  const quizName = isMobile ? 'Quiz maker' : 'Quiz';
  await expect(tabs(page, isMobile).getByRole('button')).toHaveText(isMobile ? [/Quiz maker/, /Pause/, /More tools/] : [/Quiz/, /Pause/, /More tools/]);
  await page.screenshot({ path: `test-results/quizfirst-editor-${shot}.png` });
  await press(page, isMobile, 'More tools');
  await expect(tabs(page, isMobile).getByRole('button', { name: 'Media', exact: true })).toBeVisible();
  await expect(tabs(page, isMobile).getByRole('button', { name: 'Fewer tools' })).toBeAttached();
  await page.screenshot({ path: `test-results/quizfirst-moretools-${shot}.png` });
  await tabs(page, isMobile).getByRole('button', { name: 'Fewer tools' }).scrollIntoViewIfNeeded();
  await press(page, isMobile, 'Fewer tools');
  await expect(tabs(page, isMobile).getByRole('button', { name: 'Media', exact: true })).toHaveCount(0);
  await press(page, isMobile, quizName);
  await expect(maker).toBeVisible();
});

test('quiz-first can be switched off (and stays off), bringing every tool back', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('checkbox', { name: 'Quiz-first' }).uncheck();
  await expect(page.getByRole('button', { name: 'New quiz video' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^TikTok/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Quiz-first' })).not.toBeChecked();
  await page.getByRole('button', { name: /^TikTok/ }).click();
  await expect(tabs(page, isMobile).getByRole('button', { name: 'Templates', exact: true })).toBeVisible();
  await expect(tabs(page, isMobile).getByRole('button', { name: 'More tools' })).toHaveCount(0);
  // …and back on from the editor's ⋯ menu.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Quiz-first mode' }).click(); // the menu closes as it switches
  await expect(tabs(page, isMobile).getByRole('button', { name: 'More tools' })).toBeVisible();
});
