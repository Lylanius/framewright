/**
 * "Detail detective": make look-alike versions of a picture, each with one
 * small deliberate mistake — a marking in the wrong colour, or a marking that's
 * gone missing (filled in with the colour around it).
 *
 * How it finds the "details": the picture's colours are grouped (shading of
 * one colour stays together), then split into separate patches. Small, solid
 * patches that aren't outline — cheeks, gems, stripes, eyes, tail tips — are
 * the candidates. Pure maths on pixel data, so it runs on the device and is
 * unit-tested.
 */
import { hslToRgb, rgbToHsl } from './shinyFakes';

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
export type EditKind = 'colour' | 'missing';
/** One change, with where it is (0–1 of the picture's width/height) so the reveal can circle it. */
export interface DetailEdit { kind: EditKind; label: string; box: { x: number; y: number; w: number; h: number } }

const LABEL: Record<EditKind, string> = { colour: 'Wrong colour', missing: 'Missing detail' };

interface Patch { cluster: number; pixels: number[]; x0: number; y0: number; x1: number; y1: number }

/** Group the opaque pixels' colours (k-means on colour, lightness counts less so shading stays together). */
function clusterColours(px: Pixels, k: number, rand: () => number): { label: Int16Array; light: number[]; centres: number[][] } {
  const { data, width, height } = px;
  const n = width * height;
  const feat = new Float32Array(n * 3);
  const label = new Int16Array(n).fill(-1);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const c = s * (1 - Math.abs(2 * l - 1)); // chroma: how colourful it really looks
    const a = (h * Math.PI) / 180;
    feat[i * 3] = Math.cos(a) * c;
    feat[i * 3 + 1] = Math.sin(a) * c;
    feat[i * 3 + 2] = (l - 0.5) * 0.7;
    idx.push(i);
  }
  if (!idx.length) return { label, light: [], centres: [] };
  const sample = idx.filter((_, j) => j % 3 === 0);
  const d2 = (i: number, c: number[]) => (feat[i * 3] - c[0]) ** 2 + (feat[i * 3 + 1] - c[1]) ** 2 + (feat[i * 3 + 2] - c[2]) ** 2;
  // k-means++ start.
  const centres: number[][] = [];
  const first = sample[Math.floor(rand() * sample.length)];
  centres.push([feat[first * 3], feat[first * 3 + 1], feat[first * 3 + 2]]);
  while (centres.length < k) {
    const dist = sample.map((i) => Math.min(...centres.map((c) => d2(i, c))));
    const total = dist.reduce((a, b) => a + b, 0);
    if (total <= 1e-9) break;
    let r = rand() * total, pick = sample[sample.length - 1];
    for (let j = 0; j < sample.length; j++) { r -= dist[j]; if (r <= 0) { pick = sample[j]; break; } }
    centres.push([feat[pick * 3], feat[pick * 3 + 1], feat[pick * 3 + 2]]);
  }
  for (let it = 0; it < 12; it++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const i of sample) {
      let best = 0, bd = Infinity;
      centres.forEach((c, j) => { const d = d2(i, c); if (d < bd) { bd = d; best = j; } });
      const s = sum[best]; s[0] += feat[i * 3]; s[1] += feat[i * 3 + 1]; s[2] += feat[i * 3 + 2]; s[3]++;
    }
    sum.forEach((s, j) => { if (s[3]) centres[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  for (const i of idx) {
    let best = 0, bd = Infinity;
    centres.forEach((c, j) => { const d = d2(i, c); if (d < bd) { bd = d; best = j; } });
    label[i] = best;
  }
  return { label, light: centres.map((c) => c[2] / 0.7 + 0.5), centres };
}

/** Separate patches of each colour group (pixels touching side by side). */
function findPatches(label: Int16Array, width: number, height: number): Patch[] {
  const seen = new Uint8Array(label.length);
  const out: Patch[] = [];
  const stack: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] < 0 || seen[start]) continue;
    const cl = label[start];
    const p: Patch = { cluster: cl, pixels: [], x0: width, y0: height, x1: 0, y1: 0 };
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      p.pixels.push(i);
      const x = i % width, y = (i / width) | 0;
      if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (j >= 0 && !seen[j] && label[j] === cl) { seen[j] = 1; stack.push(j); }
      }
    }
    out.push(p);
  }
  return out;
}

/** The patch plus a 1–2 px edge of in-between (anti-aliased) pixels that aren't outline or the colour around it. */
function grow(p: Patch, label: Int16Array, width: number, height: number, avoid: Set<number>, steps = 2): number[] {
  const inside = new Set(p.pixels);
  let edge = p.pixels;
  for (let s = 0; s < steps; s++) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % width, y = (i / width) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (j < 0 || inside.has(j) || label[j] < 0 || avoid.has(label[j])) continue;
        inside.add(j); next.push(j);
      }
    }
    edge = next;
  }
  return [...inside];
}

/** The colour group that surrounds a patch most (ignoring outline), and its average colour there. */
function surround(p: Patch, label: Int16Array, data: Uint8ClampedArray, width: number, height: number, ink: Set<number>): { cluster: number; rgb: [number, number, number] } | null {
  const inside = new Set(p.pixels);
  const count = new Map<number, number[]>();
  for (const i of p.pixels) {
    const x = i % width, y = (i / width) | 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
      const j = yy * width + xx;
      if (inside.has(j) || label[j] < 0 || ink.has(label[j]) || label[j] === p.cluster) continue;
      const a = count.get(label[j]) ?? [0, 0, 0, 0];
      a[0] += data[j * 4]; a[1] += data[j * 4 + 1]; a[2] += data[j * 4 + 2]; a[3]++;
      count.set(label[j], a);
    }
  }
  let best: [number, number[]] | null = null;
  for (const e of count) if (!best || e[1][3] > best[1][3]) best = e;
  if (!best || best[1][3] < 8) return null;
  const a = best[1];
  return { cluster: best[0], rgb: [a[0] / a[3], a[1] / a[3], a[2] / a[3]] };
}

/**
 * Make `count` edited copies of a picture, each with one different small
 * mistake. Returns the copies and what changed where.
 */
export function makeDetailEdits(src: Pixels, count = 3, rand: () => number = Math.random): { images: Pixels[]; edits: DetailEdit[] } {
  const { data, width, height } = src;
  const { label, light } = clusterColours(src, 9, rand);
  let opaque = 0;
  for (let i = 0; i < label.length; i++) if (label[i] >= 0) opaque++;
  // Outline / ink: the darkest groups.
  const ink = new Set<number>(light.map((l, j) => [l, j] as const).filter(([l]) => l < 0.2).map(([, j]) => j));
  const patches = findPatches(label, width, height);
  const sized = (lo: number, hi: number) => patches.filter((p) => {
    if (ink.has(p.cluster)) return false;
    const a = p.pixels.length, bw = p.x1 - p.x0 + 1, bh = p.y1 - p.y0 + 1;
    return a >= opaque * lo && a <= opaque * hi && bw >= 5 && bh >= 5 && a / (bw * bh) >= 0.22 && Math.max(bw, bh) / Math.min(bw, bh) <= 6;
  });
  let candidates = sized(0.003, 0.06);
  if (candidates.length < count) candidates = sized(0.0012, 0.12);
  // How much each patch stands out from the colour around it: real markings (a red cheek on a
  // yellow face) stand out a lot; bands of shading hardly at all, so they're rarely picked.
  const mean = (p: Patch): [number, number, number] => {
    let r = 0, g = 0, b = 0;
    for (const i of p.pixels) { r += data[i * 4]; g += data[i * 4 + 1]; b += data[i * 4 + 2]; }
    return [r / p.pixels.length, g / p.pixels.length, b / p.pixels.length];
  };
  const info = new Map(candidates.map((p) => {
    const around = surround(p, label, data, width, height, ink);
    const m = mean(p);
    const contrast = around ? Math.hypot(m[0] - around.rgb[0], m[1] - around.rgb[1], m[2] - around.rgb[2]) : 0;
    return [p, { around, contrast }] as const;
  }));
  // Prefer mid-sized details, spread around the picture, of different colour groups.
  const chosen: Patch[] = [];
  const pool = candidates.slice();
  while (chosen.length < count && pool.length) {
    const weights = pool.map((p) => {
      const a = p.pixels.length / opaque;
      let w = Math.sqrt(a) * (chosen.some((c) => c.cluster === p.cluster) ? 0.35 : 1) * Math.min(2, Math.max(0.12, info.get(p)!.contrast / 80));
      // Not right next to one already picked (so the three mistakes are in different places).
      for (const c of chosen) {
        const dx = (p.x0 + p.x1 - c.x0 - c.x1) / 2 / width, dy = (p.y0 + p.y1 - c.y0 - c.y1) / 2 / height;
        if (Math.hypot(dx, dy) < 0.12) w *= 0.15;
      }
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rand() * total, j = 0;
    for (; j < pool.length - 1; j++) { r -= weights[j]; if (r <= 0) break; }
    chosen.push(pool.splice(j, 1)[0]);
  }

  const images: Pixels[] = [];
  const edits: DetailEdit[] = [];
  chosen.forEach((p, n) => {
    const out = new Uint8ClampedArray(data);
    const { around, contrast } = info.get(p)!;
    // Alternate the two kinds; "missing" only where the detail clearly stands out (or the change wouldn't show).
    const kind: EditKind = (n % 2 === 1 || rand() < 0.35) && around && contrast >= 70 ? 'missing' : 'colour';
    const avoid = new Set<number>([...ink, ...(around ? [around.cluster] : [])]);
    const area = grow(p, label, width, height, avoid);
    if (kind === 'missing' && around) {
      for (const i of area) {
        // Keep a little of the original light and dark, so it doesn't look like a flat sticker.
        const [, , l0] = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
        const [h, s, l] = rgbToHsl(around.rgb[0], around.rgb[1], around.rgb[2]);
        const [r, g, b] = hslToRgb(h, s, Math.min(0.95, Math.max(0.05, l + (l0 - 0.5) * 0.08)));
        out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
      }
    } else {
      // A clearly different colour, keeping the shading.
      let sx = 0, sy = 0, ss = 0;
      for (const i of p.pixels) {
        const [h, s] = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
        sx += Math.cos((h * Math.PI) / 180) * s; sy += Math.sin((h * Math.PI) / 180) * s; ss += s;
      }
      const meanH = (Math.atan2(sy, sx) * 180) / Math.PI, meanS = ss / p.pixels.length;
      const shift = 120 + rand() * 120;
      for (const i of area) {
        const [h, s, l] = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
        // Grey/white/black details have no colour to turn, so give them one.
        const [r, g, b] = meanS < 0.15 ? hslToRgb(meanH + shift, 0.65, Math.min(0.75, Math.max(0.3, l))) : hslToRgb(h + shift, Math.max(s, 0.45), l);
        out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
      }
    }
    images.push({ data: out, width, height });
    const pad = 0.025;
    const x0 = Math.max(0, p.x0 / width - pad), y0 = Math.max(0, p.y0 / height - pad);
    const x1 = Math.min(1, (p.x1 + 1) / width + pad), y1 = Math.min(1, (p.y1 + 1) / height + pad);
    edits.push({ kind, label: LABEL[kind], box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } });
  });

  // Not enough details found (very plain picture): turn a small round spot a different colour instead.
  while (images.length < count) {
    const out = new Uint8ClampedArray(data);
    const opaqueIdx: number[] = [];
    for (let i = 0; i < label.length; i += 7) if (label[i] >= 0 && !ink.has(label[i])) opaqueIdx.push(i);
    const c = opaqueIdx[Math.floor(rand() * opaqueIdx.length)] ?? (width * height) >> 1;
    const cx = c % width, cy = (c / width) | 0, rad = Math.max(6, Math.round(Math.min(width, height) * 0.06));
    const shift = 120 + rand() * 120;
    for (let y = Math.max(0, cy - rad); y < Math.min(height, cy + rad); y++) for (let x = Math.max(0, cx - rad); x < Math.min(width, cx + rad); x++) {
      const i = y * width + x;
      if ((x - cx) ** 2 + (y - cy) ** 2 > rad * rad || label[i] < 0 || ink.has(label[i])) continue;
      const [h, s, l] = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      const [r, g, b] = hslToRgb(h + shift, Math.max(s, 0.5), l);
      out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
    }
    images.push({ data: out, width, height });
    edits.push({ kind: 'colour', label: LABEL.colour, box: { x: Math.max(0, (cx - rad) / width - 0.02), y: Math.max(0, (cy - rad) / height - 0.02), w: (rad * 2) / width + 0.04, h: (rad * 2) / height + 0.04 } });
  }
  return { images, edits };
}
