/**
 * "Save 16:9 Thumbnail": draws the picked round's four pictures as a neutral
 * A/B/C/D grid beside big arcade-style text, 1920 × 1080, and saves it as a PNG.
 * Everything is drawn on this device with the same renderer as the video — no
 * picture is uploaded anywhere.
 */
import { createProject } from '../core/defaults';
import { buildThumbnail, THUMB_H, THUMB_W, type QuizOptions } from '../core/quiz';
import type { MediaItem, ProjectSettings } from '../core/types';
import { renderFrame } from '../engine/compositor';
import { saveFile } from '../platform/download';
import { ensureFont } from '../styles/fonts';

const ID = '__thumb_pic';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('One of the pictures couldn’t be read.'));
    img.src = url;
  });
}

/** Draw the thumbnail onto a fresh 1920 × 1080 canvas. `urls` are the four pictures in A–D order. */
export async function drawThumbnail(
  urls: (string | null)[],
  opts: Pick<QuizOptions, 'background' | 'bgColour' | 'accent' | 'kind'>,
  rounds: number,
  settings: ProjectSettings,
): Promise<HTMLCanvasElement> {
  if (urls.length < 4 || !urls.every(Boolean)) throw new Error('Pick all four pictures for this round first.');
  const imgs = await Promise.all(urls.map((u) => loadImage(u as string)));
  await ensureFont('Archivo Black');
  const media: MediaItem[] = imgs.map((im, i) => ({
    id: `${ID}${i}`, name: `Picture ${'ABCD'[i]}`, kind: 'image', mimeType: 'image/png', size: 0, duration: 0,
    width: im.naturalWidth, height: im.naturalHeight, hasAudio: false, fingerprint: `${ID}${i}`, importedAt: 0,
  }));
  const project = buildThumbnail(createProject('Thumbnail', settings), media, opts, rounds);
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d')!;
  renderFrame(ctx, project, 0, {
    getVisual: (clip) => {
      const i = clip.mediaId?.startsWith(ID) ? +clip.mediaId.slice(ID.length) : -1;
      return imgs[i] ? { src: imgs[i], width: imgs[i].naturalWidth, height: imgs[i].naturalHeight } : null;
    },
  }, { scale: 1, draft: false });
  return canvas;
}

export const toPng = (c: HTMLCanvasElement): Promise<Blob> =>
  new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the picture file.'))), 'image/png'));

/** Make the thumbnail and save it. Returns the file name, or null if the save was cancelled. */
export async function saveThumbnail(
  urls: (string | null)[],
  opts: Pick<QuizOptions, 'background' | 'bgColour' | 'accent' | 'kind'>,
  rounds: number,
  settings: ProjectSettings,
  name = 'quiz',
): Promise<string | null> {
  const blob = await toPng(await drawThumbnail(urls, opts, rounds, settings));
  const file = `${name.replace(/[^\w\- ]+/g, '').trim() || 'quiz'}-thumbnail-1920x1080.png`;
  return (await saveFile(file, blob)) === 'saved' ? file : null;
}
