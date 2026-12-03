import { expect, test, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fakeHosts } from '../helpers/fakeHosts';

// Background music: the Quiz maker section, the looping bed with dips under cries, and the real exported audio.
const f = (n: string) => path.resolve('tests/fixtures', n);
const LOOP_SECONDS = 8 * 4 * (60 / 140); // Retro 8-Bit: 8 bars at 140 bpm

async function openQuizMaker(page: Page, isMobile: boolean) {
  await page.getByRole('button', { name: /^TikTok/ }).click();
  if (isMobile) await page.locator('.mobile-tabs').getByRole('button', { name: 'Templates' }).tap();
  else await page.locator('.rail').getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Make a quiz' }).click();
}
const project = (page: Page) => page.evaluate(() => (window as any).__fw.app.getState().project);

test('Background Music section sits under Sound effects with the right choices and an 18% default', async ({ page, isMobile }) => {
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  const section = page.getByRole('group', { name: 'Background Music' });
  await expect(section).toBeVisible();
  // Directly under the Sound effects checkbox.
  const order = await page.evaluate(() => {
    const label = [...document.querySelectorAll('label.row')].find((l) => /Sound effects/.test(l.textContent ?? ''))!;
    return label.nextElementSibling?.getAttribute('aria-label');
  });
  expect(order).toBe('Background Music');
  for (const name of ['None', 'Retro 8-Bit', 'Arcade Pulse', 'Chill Lo-Fi', 'Custom MP3/WAV']) await expect(section.getByRole('radio', { name })).toBeVisible();
  await expect(section.getByRole('radio', { name: 'None' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Music volume value')).toHaveCount(0); // nothing to set until there is music
  await section.getByRole('radio', { name: 'Chill Lo-Fi' }).click();
  await expect(page.getByLabel('Music volume value')).toHaveValue('18');
  await section.scrollIntoViewIfNeeded();
  await section.screenshot({ path: `test-results/music-section-${isMobile ? 'phone' : 'desktop'}.png` });
  // Hear it: toggles on and off.
  const hear = section.getByRole('button', { name: 'Hear the music' });
  await hear.click();
  await expect(section.getByRole('button', { name: 'Stop the music' })).toBeVisible();
  await section.getByRole('button', { name: 'Stop the music' }).click();
  await expect(hear).toBeVisible();
  // Custom: a file picker appears, and making the quiz without a file says so.
  await section.getByRole('radio', { name: 'Custom MP3/WAV' }).click();
  await expect(section.getByRole('button', { name: 'Choose a music file' })).toBeVisible();
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Choose a music file first/ })).toBeVisible();
});

test('a custom music file is used, loops to fill a longer video, and fades out', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await openQuizMaker(page, isMobile);
  await page.getByRole('radio', { name: 'Custom MP3/WAV' }).click();
  await page.getByLabel('Music file').setInputFiles(f('cry.ogg')); // any audio file will do
  await page.locator('.quiz-round input[type=file]').first().setInputFiles(f('creature.png'));
  await page.getByLabel('Round 1 answer A').fill('Alpha');
  await page.getByLabel('Round 1 answer B').fill('Beta');
  await page.getByRole('button', { name: /Add 1 round/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 1 quiz round/ })).toBeVisible({ timeout: 60_000 });
  const p = await project(page);
  const music = p.tracks.find((t: any) => t.name === 'Background music');
  expect(music.clips).toHaveLength(1);
  const c = music.clips[0];
  expect(c.name).toBe('Background music');
  expect(c.loop).toBe(true); // the file is shorter than the video, so it repeats
  expect(c.volume).toBeCloseTo(0.18, 5);
  expect(c.fadeOut).toBeCloseTo(0.8, 5);
  const end = Math.max(...p.tracks.flatMap((t: any) => t.clips.map((x: any) => x.start + x.duration)));
  expect(c.start + c.duration).toBeCloseTo(end, 2);
});

test('guess the cry: music loops cleanly, dips under each cry, fades out — in the preview and in the exported file', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'long desktop export');
  test.setTimeout(420_000);
  await fakeHosts(page);
  await page.goto('/');
  await openQuizMaker(page, false);
  await page.getByRole('radio', { name: 'Guess the cry' }).click();
  await page.getByLabel('Generation', { exact: true }).selectOption('1');
  await page.getByLabel('How many rounds', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Fill 2 rounds' }).click();
  await expect(page.locator('.shiny-slot img')).toHaveCount(8, { timeout: 60_000 });
  await expect(page.getByText(/Cry ready/)).toHaveCount(2, { timeout: 60_000 });
  await page.getByLabel('Sound effects', { exact: false }).first().uncheck(); // just the music and the cries
  await page.getByRole('radio', { name: 'Retro 8-Bit' }).click();
  await page.getByRole('button', { name: /Add 2 rounds/ }).click();
  await expect(page.locator('.toast', { hasText: /Made 2 quiz rounds/ })).toBeVisible({ timeout: 90_000 });

  // --- The timeline: one looping music clip, ducked under every cry.
  const p = await project(page);
  const music = p.tracks.find((t: any) => t.name === 'Background music').clips;
  expect(music).toHaveLength(1);
  const m = music[0];
  expect(m.loop).toBe(true);
  expect(m.volume).toBeCloseTo(0.18, 5);
  expect(m.fadeOut).toBeCloseTo(0.8, 5);
  const cries = p.tracks.find((t: any) => t.name === 'Pokémon cries').clips as any[];
  expect(cries).toHaveLength(4);
  const keys = m.keyframes.volume as { t: number; v: number }[];
  expect(keys.some((k) => Math.abs(k.v - 0.04) < 1e-9)).toBe(true);
  for (const k of keys) expect([0.04, 0.18]).toContain(Number(k.v.toFixed(2)));
  for (const c of cries) {
    const at = c.start - m.start + c.duration / 2; // the middle of a cry
    const v = await page.evaluate(({ keys, at }) => { // read the volume the way the app does
      let out = keys[0].v;
      for (let i = 0; i < keys.length - 1; i++) if (at >= keys[i].t && at <= keys[i + 1].t) { const x = (at - keys[i].t) / (keys[i + 1].t - keys[i].t); out = keys[i].v + (keys[i + 1].v - keys[i].v) * x; }
      return out;
    }, { keys, at });
    expect(v).toBeCloseTo(0.04, 2);
  }
  const total = m.duration;
  console.log('cries', JSON.stringify(cries.map((c) => [+c.start.toFixed(2), +c.duration.toFixed(2)])), 'total', total);
  expect(total).toBeGreaterThan(LOOP_SECONDS * 1.2); // long enough that the tune has to repeat

  // --- The preview: the tune plays, ducks under a cry, and stops when paused.
  const free = (t: number, len = 0.6) => cries.every((c) => t + len < c.start - 0.2 || t > c.start + c.duration + 1.0);
  let tFree = 0;
  for (let t = m.start + 1; t < total; t += 0.25) if (free(t)) { tFree = t; break; }
  expect(tFree).toBeGreaterThan(0);
  const gainNow = () => page.evaluate(() => { const bed = (window as any).__fwPlayer.bed; const v = [...bed.voices.values()][0]; return v ? { n: bed.voices.size, g: v.gain.gain.value as number } : { n: 0, g: -1 }; });
  await page.evaluate((t) => { const pl = (window as any).__fwPlayer; pl.seek(t); void pl.play(); }, tFree);
  await page.waitForTimeout(900);
  const calm = await gainNow();
  expect(calm.n).toBe(1);
  expect(calm.g).toBeGreaterThan(0.12); expect(calm.g).toBeLessThan(0.22);
  await page.evaluate((t) => (window as any).__fwPlayer.seek(t), cries[0].start + cries[0].duration * 0.5);
  await page.waitForTimeout(700);
  const ducked = await gainNow();
  expect(ducked.n).toBe(1);
  expect(ducked.g).toBeLessThan(0.08);
  await page.evaluate(() => (window as any).__fwPlayer.pause());
  expect((await gainNow()).n).toBe(0);

  // --- The exported file. First with the cries muted, so only the music (and its dips) can be heard.
  const exportTo = async (name: string) => {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'MP4', exact: true }).click();
    await page.locator('.dialog footer .btn.primary').click();
    const save = page.getByRole('button', { name: /Save .*\.mp4/ });
    await expect(save).toBeVisible({ timeout: 200_000 });
    const [d] = await Promise.all([page.waitForEvent('download'), save.click()]);
    const out = info.outputPath(name);
    await d.saveAs(out);
    await page.keyboard.press('Escape');
    return out;
  };
  await page.evaluate(() => { const a = (window as any).__fw.app.getState(); a.apply('Mute cries', (pr: any) => ({ ...pr, tracks: pr.tracks.map((t: any) => (t.name === 'Pokémon cries' ? { ...t, muted: true } : t)) })); });
  const musicOnly = await exportTo('music-only.mp4');
  const db = (file: string, from: number, len: number): number => {
    const r = spawnSync('ffmpeg', ['-v', 'info', '-ss', String(from), '-t', String(len), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    const mm = /mean_volume: (-?[\d.]+|-inf) dB/.exec(`${r.stderr}`);
    return mm ? (mm[1] === '-inf' ? -200 : parseFloat(mm[1])) : -200;
  };
  const pcm = (file: string, from: number, len: number): Float32Array => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
    const b = r.stdout as Buffer;
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
  const free0 = tFree;
  const quiet = db(musicOnly, free0, 0.6);
  console.log('music alone level', quiet, 'dB');
  expect(quiet).toBeGreaterThan(-48); // it is there…
  expect(quiet).toBeLessThan(-18); // …but low (18%), under the effects
  const c0 = cries[0];
  const dip = db(musicOnly, c0.start + 0.12, Math.max(0.2, Math.min(0.5, c0.duration - 0.25)));
  console.log('music during a cry', dip, 'dB');
  expect(dip).toBeLessThan(quiet - 8); // ducked to 4% (about 13 dB down)
  // It comes back up afterwards.
  const back = db(musicOnly, c0.start + c0.duration + 0.9, 0.5);
  console.log('music after the cry', back, 'dB');
  expect(back).toBeGreaterThan(dip + 8);

  // Fade-out over the last 0.8 s.
  const end = m.start + total;
  const before = db(musicOnly, end - 2.2, 0.6);
  const last = db(musicOnly, end - 0.35, 0.3);
  console.log('before fade / last 0.3 s', before, last);
  expect(last).toBeLessThan(before - 6);

  // Then with the cries on: they ride clearly over the music.
  await page.evaluate(() => { const a = (window as any).__fw.app.getState(); a.apply('Unmute cries', (pr: any) => ({ ...pr, tracks: pr.tracks.map((t: any) => (t.name === 'Pokémon cries' ? { ...t, muted: false } : t)) })); });
  const withCries = await exportTo('music-and-cries.mp4');
  const cryLevel = db(withCries, c0.start + 0.05, Math.max(0.2, Math.min(0.6, c0.duration - 0.1)));
  console.log('cry over music', cryLevel, 'dB; music alone', quiet);
  expect(cryLevel).toBeGreaterThan(quiet + 8);
  // Seamless loop (dips taken out so any stretch can be compared): the same moment of the tune one loop later is the
  // same sound, in step — no gap, no hiccup, no drift at the join.
  await page.evaluate(() => { const a = (window as any).__fw.app.getState(); a.apply('Remove dips', (pr: any) => ({ ...pr, tracks: pr.tracks.map((t: any) => (t.name === 'Background music' ? { ...t, clips: t.clips.map((cl: any) => ({ ...cl, keyframes: {} })) } : t)) })); });
  await page.evaluate(() => { const a = (window as any).__fw.app.getState(); a.apply('Mute cries', (pr: any) => ({ ...pr, tracks: pr.tracks.map((t: any) => (t.name === 'Pokémon cries' ? { ...t, muted: true } : t)) })); });
  const plain = await exportTo('music-plain.mp4');
  const loopAt = 1.5;
  const a = pcm(plain, loopAt, 0.8), b = pcm(plain, loopAt + LOOP_SECONDS, 0.8);
  const n = Math.min(a.length, b.length);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  const corr = ab / Math.sqrt(aa * bb);
  console.log('loop correlation', corr.toFixed(3));
  expect(corr).toBeGreaterThan(0.9);
  // Right across the join the music carries on at the same level.
  const across = db(plain, LOOP_SECONDS - 0.15, 0.3), around = db(plain, LOOP_SECONDS - 1.5, 0.6);
  console.log('across the join', across, 'around', around);
  expect(across).toBeGreaterThan(around - 5);
  fs.mkdirSync('test-results', { recursive: true });
});
