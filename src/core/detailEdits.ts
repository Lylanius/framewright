/**
 * "Detail detective": make look-alike versions of a picture, each with one
 * small deliberate mistake (a "Mandela effect" edit):
 * - a marking in the wrong colour,
 * - a marking that's gone missing (filled in with the colour around it),
 * - a detail drawn bigger (a smooth magnify on one spot — an eye, a cheek, a gem),
 * - the whole picture mirrored (only for pictures that aren't symmetric, or it wouldn't show).
 *
 * How it finds the "details": the picture's colours are grouped (shading of
 * one colour stays together), then split into separate patches. Small, solid
 * patches that aren't outline — cheeks, gems, stripes, eyes, tail tips — are
 * the candidates. Pure maths on pixel data, so it runs on the device and is
 * unit-tested.
 */
import { hslToRgb, rgbToHsl } from './shinyFakes';

export interface Pixels { data: Uint8ClampedArray; width: number; height: number }
export type EditKind = 'colour' | 'missing' | 'bigger' | 'mirror';
/** One change, with where it is (0–1 of the picture's width/height) so the reveal can circle it. */
export interface DetailEdit { kind: EditKind; label: string; box: { x: number; y: number; w: number; h: number } }
export interface DetailOptions {
  /** Which kinds of mistake may be used (default: all). */
  kinds?: EditKind[];
}

const LABEL: Record<EditKind, string> = { colour: 'Wrong colour', missing: 'Missing detail', bigger: 'Wrong size', mirror: 'Mirrored' };
const ALL_KINDS: EditKind[] = ['colour', 'missing', 'bigger', 'mirror'];

interface Box { x0: number; y0: number; x1: number; y1: number }

/** The box around the picture's solid pixels. */
export function opaqueBox(px: Pixels): Box | null {
  const { data, width, height } = px;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/**
 * How different the picture looks mirrored (0 = perfectly symmetric, 1 = nothing matches).
 * Official artwork is usually 0.25–0.85 (pose and lighting); under ~0.15 a flip wouldn't be noticed.
 */
export function asymmetry(px: Pixels, box: Box): number {
  const { data, width } = px;
  let diff = 0, n = 0;
  const step = Math.max(1, Math.round((box.x1 - box.x0) / 220));
  for (let y = box.y0; y <= box.y1; y += step) for (let x = box.x0; x <= box.x1; x += step) {
    const i = (y * width + x) * 4, j = (y * width + (box.x0 + box.x1 - x)) * 4;
    const a = data[i + 3] >= 128, b = data[j + 3] >= 128;
    if (!a && !b) continue;
    n++;
    if (a !== b) diff++;
    else diff += Math.min(1, Math.hypot(data[i] - data[j], data[i + 1] - data[j + 1], data[i + 2] - data[j + 2]) / 150);
  }
  return n ? diff / n : 0;
}

/** The picture flipped left-to-right about its own middle (so it stays in the same place). */
function mirrored(px: Pixels, box: Box): Uint8ClampedArray {
  const { data, width } = px;
  const out = new Uint8ClampedArray(data);
  for (let y = box.y0; y <= box.y1; y++) for (let x = box.x0; x <= box.x1; x++) {
    const i = (y * width + x) * 4, j = (y * width + (box.x0 + box.x1 - x)) * 4;
    out[i] = data[j]; out[i + 1] = data[j + 1]; out[i + 2] = data[j + 2]; out[i + 3] = data[j + 3];
  }
  return out;
}

/**
 * One spot drawn bigger: a smooth magnify inside a circle (strongest in the
 * middle, none at the edge, so there's no seam). Colours are blended with
 * their see-through-ness taken into account, so edges don't go dark.
 */
function magnified(px: Pixels, cx: number, cy: number, R: number, m: number): Uint8ClampedArray {
  const { data, width, height } = px;
  const out = new Uint8ClampedArray(data);
  const at = (x: number, y: number) => (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(height - 1, Math.ceil(cy + R)); y++) {
    for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(width - 1, Math.ceil(cx + R)); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, r = Math.hypot(dx, dy);
      if (r >= R) continue;
      const t = r / R, k = 1 / m + (1 - 1 / m) * t * t;
      const sx = cx + dx * k - 0.5, sy = cy + dy * k - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const taps = [at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)];
      const wts = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
      let rr = 0, gg = 0, bb = 0, aa = 0;
      for (let q = 0; q < 4; q++) {
        const i = taps[q], al = data[i + 3] * wts[q];
        rr += data[i] * al; gg += data[i + 1] * al; bb += data[i + 2] * al; aa += al;
      }
      const o = (y * width + x) * 4;
      if (aa > 0) { out[o] = rr / aa; out[o + 1] = gg / aa; out[o + 2] = bb / aa; }
      out[o + 3] = aa;
    }
  }
  return out;
}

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
export function makeDetailEdits(src: Pixels, count = 3, rand: () => number = Math.random, opts: DetailOptions = {}): { images: Pixels[]; edits: DetailEdit[] } {
  const { data, width, height } = src;
  const allow = new Set(opts.kinds ?? ALL_KINDS);
  // At most one mirrored copy, and only when mirroring would actually show.
  const whole = opaqueBox(src);
  const mirror = allow.has('mirror') && !!whole && (count === 1 || rand() < 0.5 || !['colour', 'missing', 'bigger'].some((k) => allow.has(k as EditKind))) && asymmetry(src, whole) >= 0.15;
  const spots = count - (mirror ? 1 : 0);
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
  while (chosen.length < spots && pool.length) {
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
  const pad = 0.025;
  const boxOf = (x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.max(0, x0 / width - pad), b = Math.max(0, y0 / height - pad);
    const c = Math.min(1, x1 / width + pad), d = Math.min(1, y1 / height + pad);
    return { x: a, y: b, w: c - a, h: d - b };
  };
  // Usually one of the details is drawn bigger instead of recoloured.
  const colourKinds = (['colour', 'missing'] as const).filter((k) => allow.has(k));
  const biggerAt = allow.has('bigger') && chosen.length && (!colourKinds.length || rand() < 0.6) ? Math.floor(rand() * chosen.length) : -1;
  // Eyes and other small dark spots can't be recoloured (they're with the outline), but drawn bigger they're the classic mistake.
  const inkSpots = patches.filter((p) => {
    if (!ink.has(p.cluster)) return false;
    const a = p.pixels.length, bw = p.x1 - p.x0 + 1, bh = p.y1 - p.y0 + 1;
    return a >= opaque * 0.001 && a <= opaque * 0.03 && bw >= 4 && bh >= 4 && a / (bw * bh) >= 0.35 && Math.max(bw, bh) / Math.min(bw, bh) <= 2.5;
  });
  const short = Math.min(width, height);
  const bigger = (cx: number, cy: number, size: number) => {
    const R = Math.min(short * 0.13, Math.max(short * 0.05, size * 0.85 + 4));
    images.push({ data: magnified(src, cx, cy, R, 1.55), width, height });
    edits.push({ kind: 'bigger', label: LABEL.bigger, box: boxOf(cx - R, cy - R, cx + R, cy + R) });
  };
  const centre = (p: Patch) => {
    let sx = 0, sy = 0;
    for (const i of p.pixels) { sx += (i % width) + 0.5; sy += ((i / width) | 0) + 0.5; }
    return [sx / p.pixels.length, sy / p.pixels.length] as const;
  };
  chosen.forEach((p0, n) => {
    if (n === biggerAt || !colourKinds.length) {
      // An eye (if there's one away from the other mistakes) half the time; otherwise this detail.
      const far = inkSpots.filter((s) => chosen.every((c, k) => k === n || Math.hypot((s.x0 + s.x1 - c.x0 - c.x1) / 2 / width, (s.y0 + s.y1 - c.y0 - c.y1) / 2 / height) >= 0.12));
      const p = far.length && rand() < 0.5 ? far[Math.floor(rand() * far.length)] : p0;
      const [cx, cy] = centre(p);
      bigger(cx, cy, Math.max(p.x1 - p.x0, p.y1 - p.y0));
      return;
    }
    const p = p0;
    const out = new Uint8ClampedArray(data);
    const { around, contrast } = info.get(p)!;
    // Alternate the two kinds; "missing" only where the detail clearly stands out (or the change wouldn't show).
    const kind: EditKind = allow.has('missing') && (n % 2 === 1 || rand() < 0.35 || !allow.has('colour')) && around && contrast >= 70 ? 'missing' : 'colour';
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
    edits.push({ kind, label: LABEL[kind], box: boxOf(p.x0, p.y0, p.x1 + 1, p.y1 + 1) });
  });

  // Not enough details found (very plain picture): change a small round spot instead.
  while (images.length < spots) {
    const out = new Uint8ClampedArray(data);
    const opaqueIdx: number[] = [];
    for (let i = 0; i < label.length; i += 7) if (label[i] >= 0 && !ink.has(label[i])) opaqueIdx.push(i);
    const c = opaqueIdx[Math.floor(rand() * opaqueIdx.length)] ?? (width * height) >> 1;
    if (!allow.has('colour') && allow.has('bigger')) {
      // Eyes first, if any are left over.
      const eye = inkSpots[images.length % Math.max(1, inkSpots.length)];
      if (eye) { const [ex, ey] = centre(eye); bigger(ex, ey, Math.max(eye.x1 - eye.x0, eye.y1 - eye.y0)); } else bigger((c % width) + 0.5, ((c / width) | 0) + 0.5, short * 0.08);
      continue;
    }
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

  if (mirror && whole) {
    // Placed among the others at random, so "Edit 3" isn't always the flipped one.
    const at = Math.floor(rand() * (images.length + 1));
    images.splice(at, 0, { data: mirrored(src, whole), width, height });
    edits.splice(at, 0, { kind: 'mirror', label: LABEL.mirror, box: boxOf(whole.x0, whole.y0, whole.x1 + 1, whole.y1 + 1) });
  }
  return { images, edits };
}
