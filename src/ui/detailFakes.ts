/** Browser side of Detail detective: read the real picture, write three pictures that each have one small mistake. */
import { makeDetailEdits } from '../core/detailEdits';
import type { MarkBox } from '../core/quiz';

const MAX = 700; // plenty for a card in a 1080-wide video, and quick to work on

function load(file: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That picture couldn’t be opened. Try a PNG or JPEG.')); };
    img.src = url;
  });
}

/** Three copies of `real`, each with one deliberate mistake, and where each mistake is. */
export async function makeDetailFiles(real: File, count = 3): Promise<{ files: File[]; marks: MarkBox[]; labels: string[] }> {
  const img = await load(real);
  const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k)); canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // Let the page breathe before the number-crunching.
  await new Promise((r) => setTimeout(r, 0));
  const { images, edits } = makeDetailEdits({ data: src.data, width: src.width, height: src.height }, count);
  const files: File[] = [];
  const base = real.name.replace(/\.\w+$/, '');
  for (const [i, im] of images.entries()) {
    ctx.putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((x) => (x ? res(x) : rej(new Error('Couldn’t make the edited picture.'))), 'image/png'));
    files.push(new File([blob], `${base} edit ${i + 1}.png`, { type: 'image/png' }));
  }
  return { files, marks: edits.map((e) => e.box), labels: edits.map((e) => e.label) };
}
