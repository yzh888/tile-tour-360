// Room understanding, shared by the browser (uploaded photos) and tools/precompute.mjs (demo panoramas).
// Input: a segmentation (wall / floor / ceiling / other per pixel) and the image.
// Output: a mask texture (R floor, B wall, G lighting) and the room's wall outline,
// so floor tiles can be laid in perspective and wall tiles wrapped around the walls.
// No DOM, no WebGL: plain typed arrays only.

export const G = { OTHER: 0, WALL: 1, FLOOR: 2, CEIL: 3 };
export const LUT_N = 2048; // wall outline samples around the camera
const ADE = { wall: 0, floor: 3, ceiling: 5 }; // ADE20K class ids used by SegFormer
import { lineSegments, cameraFromLines } from "./lines.js?v=24";
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- cameras
// pano:  { type: "pano", w, h }                     equirectangular image
// photo: { type: "photo", w, h, fpx, pitch, roll }  pinhole, fpx = focal length in pixels; the camera ray
//        (x, y, -1) is turned by roll about the view axis, then by pitch about x
export function dirAt(cam, x, y, out = [0, 0, 0]) {
  if (cam.type === "pano") {
    const lon = (x / cam.w - 0.5) * TAU, lat = (0.5 - y / cam.h) * Math.PI;
    out[0] = Math.cos(lat) * Math.sin(lon); out[1] = Math.sin(lat); out[2] = -Math.cos(lat) * Math.cos(lon);
    return out;
  }
  let cx = (x - cam.w / 2) / cam.fpx, cy = -(y - cam.h / 2) / cam.fpx;
  if (cam.roll) {
    const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
    [cx, cy] = [cx * cr - cy * sr, cx * sr + cy * cr];
  }
  const c = Math.cos(cam.pitch), s = Math.sin(cam.pitch);
  const X = cx, Y = cy * c + s, Z = cy * s - c; // rotate (cx, cy, -1) about x by pitch
  const n = Math.hypot(X, Y, Z);
  out[0] = X / n; out[1] = Y / n; out[2] = Z / n;
  return out;
}

// phone main cameras are roughly 67 degrees across the long side
export function photoCamera(w, h, { hfov = 67, pitch = -10 } = {}) {
  return { type: "photo", w, h, fpx: (Math.max(w, h) / 2) / Math.tan((hfov * Math.PI) / 360), pitch: (pitch * Math.PI) / 180, roll: 0 };
}

// ---------------------------------------------------------------- segmentation helpers
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

// RGB(A) bytes of an S x S image (or S = [width, height]) -> normalised CHW float tensor data
export function toPixelValues(px, S, channels = 4) {
  const n = Array.isArray(S) ? S[0] * S[1] : S * S, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[c * n + i] = (px[i * channels + c] / 255 - MEAN[c]) / STD[c];
  }
  return out;
}

// the model's output grid: L x L, or [width, height] for a photo fed at its own aspect ratio
const dims = (L) => (Array.isArray(L) ? L : [L, L]);

// 150-class logits (C x Lh x Lw) -> probabilities of our 4 groups (4 x Lh x Lw)
export function groupProbs(logits, L) {
  const [Lw, Lh] = dims(L), N = Lw * Lh, C = logits.length / N;
  const out = new Float32Array(4 * N);
  for (let i = 0; i < N; i++) {
    let m = -Infinity;
    for (let c = 0; c < C; c++) m = Math.max(m, logits[c * N + i]);
    let sum = 0;
    for (let c = 0; c < C; c++) sum += Math.exp(logits[c * N + i] - m);
    const pw = Math.exp(logits[ADE.wall * N + i] - m) / sum;
    const pf = Math.exp(logits[ADE.floor * N + i] - m) / sum;
    const pc = Math.exp(logits[ADE.ceiling * N + i] - m) / sum;
    out[G.WALL * N + i] = pw; out[G.FLOOR * N + i] = pf; out[G.CEIL * N + i] = pc;
    out[G.OTHER * N + i] = Math.max(0, 1 - pw - pf - pc);
  }
  return out;
}

function sampleProbs(probs, Lw, Lh, x, y, out) {
  // bilinear sample of the 4 group maps at grid coords (x, y)
  x = Math.min(Lw - 1, Math.max(0, x - 0.5)); y = Math.min(Lh - 1, Math.max(0, y - 0.5));
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(Lw - 1, x0 + 1), y1 = Math.min(Lh - 1, y0 + 1);
  const fx = x - x0, fy = y - y0, N = Lw * Lh;
  for (let g = 0; g < 4; g++) {
    const o = g * N;
    const a = probs[o + y0 * Lw + x0], b = probs[o + y0 * Lw + x1], c = probs[o + y1 * Lw + x0], d = probs[o + y1 * Lw + x1];
    out[g] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  return out;
}

// Per-pixel labels for a photo from one segmentation pass (probs at L x L covering the whole photo)
export function labelsFromProbs(probs, L, w, h) {
  const labels = new Uint8Array(w * h), p = [0, 0, 0, 0], [Lw, Lh] = dims(L);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      sampleProbs(probs, Lw, Lh, ((x + 0.5) / w) * Lw, ((y + 0.5) / h) * Lh, p);
      let best = 0;
      for (let g = 1; g < 4; g++) if (p[g] > p[best]) best = g;
      labels[y * w + x] = best;
    }
  }
  return labels;
}

// Graph-based segmentation (Felzenszwalb & Huttenlocher 2004): the photo cut into regions of like colour
// whose borders follow its real edges. Returns each pixel's region id.
export function colourRegions(rgba, w, h, { k = 450, minSize = Math.round((w * h) / 4000), barrier = null } = {}) {
  const n = w * h, R = new Float32Array(n), Gc = new Float32Array(n), B = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const o = (yy * w + xx) * 4;
      r += rgba[o]; g += rgba[o + 1]; b += rgba[o + 2]; c++;
    }
    const i = y * w + x;
    R[i] = r / c; Gc[i] = g / c; B[i] = b / c;
  }
  // edges to the right and below, bucket-sorted by colour distance
  const nbar = barrier ? barrier.reduce((c, v) => c + v, 0) : 0, E = 2 * n + 4 * nbar;
  const NB = 443, cnt = new Int32Array(NB + 1), ea = new Int32Array(E), eb = new Int32Array(E), ew = new Uint16Array(E);
  let m = 0;
  const add = (i, j) => {
    // never merge across a straight edge (a door frame, a cabinet side), however alike the colours
    if (barrier && (barrier[i] || barrier[j])) return;
    const d = Math.round(Math.hypot(R[i] - R[j], Gc[i] - Gc[j], B[i] - B[j]));
    ea[m] = i; eb[m] = j; ew[m] = d; cnt[d + 1]++; m++;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x < w - 1) add(i, i + 1);
    if (y < h - 1) add(i, i + w);
  }
  for (let d = 1; d <= NB; d++) cnt[d] += cnt[d - 1];
  // barrier pixels join a neighbour in the speck pass: give them edges there only
  const mainM = m;
  if (barrier) for (let i = 0; i < n; i++) {
    if (!barrier[i]) continue;
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= n) continue;
      ea[m] = i; eb[m] = j; ew[m] = 0; m++;
    }
  }
  const order = new Int32Array(mainM);
  for (let e = 0; e < mainM; e++) order[cnt[ew[e]]++] = e;
  const parent = new Int32Array(n), size = new Int32Array(n).fill(1), thr = new Float32Array(n).fill(k);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const e of order) {
    let a = find(ea[e]), b = find(eb[e]);
    if (a === b) continue;
    const wgt = ew[e];
    if (wgt <= thr[a] && wgt <= thr[b]) {
      if (size[a] < size[b]) [a, b] = [b, a];
      parent[b] = a; size[a] += size[b]; thr[a] = wgt + k / size[a];
    }
  }
  // barrier pixels, then specks, join a neighbour
  for (let e = mainM; e < m; e++) {
    const a = find(ea[e]), b = find(eb[e]);
    if (a !== b && size[a] === 1 && barrier[ea[e]] && !barrier[eb[e]]) { parent[a] = b; size[b]++; }
  }
  for (const e of order) {
    let a = find(ea[e]), b = find(eb[e]);
    if (a !== b && (size[a] < minSize || size[b] < minSize)) {
      if (size[a] < size[b]) [a, b] = [b, a];
      parent[b] = a; size[a] += size[b];
    }
  }
  const comp = new Int32Array(n);
  for (let i = 0; i < n; i++) comp[i] = find(i);
  return comp;
}

// Labels for a photo decided region by region instead of pixel by pixel: the model sees the photo at a
// quarter of its resolution, so on things it is unsure of (a wardrobe front flush with the wall) its
// per-pixel answer breaks into blobs. Each colour region takes its average answer; a wall or floor that
// the model is not clearly sure of is left alone, which looks far better than tiles in patches.
// long straight edges, drawn 1 px wide and stretched a little at both ends so regions cannot leak past them
export function lineBarrier(rgba, w, h) {
  const bar = new Uint8Array(w * h);
  for (const s of lineSegments(rgba, w, h, { minLen: Math.max(w, h) * 0.06 })) {
    const dx = (s.x2 - s.x1) / s.len, dy = (s.y2 - s.y1) / s.len, ext = 6;
    for (let t = -ext; t <= s.len + ext; t += 0.5) {
      const x = Math.round(s.x1 + dx * t), y = Math.round(s.y1 + dy * t);
      if (x >= 0 && y >= 0 && x < w && y < h) bar[y * w + x] = 1;
    }
  }
  return bar;
}

export function labelsByRegion(probs, L, rgba, w, h) {
  const n = w * h, comp = colourRegions(rgba, w, h, { barrier: lineBarrier(rgba, w, h) });
  const pix = new Float32Array(n * 4), sum = new Float32Array(n * 4), count = new Int32Array(n), p = [0, 0, 0, 0];
  const [Lw, Lh] = dims(L);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = comp[i];
    sampleProbs(probs, Lw, Lh, ((x + 0.5) / w) * Lw, ((y + 0.5) / h) * Lh, p);
    for (let g = 0; g < 4; g++) { pix[i * 4 + g] = p[g]; sum[c * 4 + g] += p[g]; }
    count[c]++;
  }
  // pixel answers per region, to tell a region split between two surfaces (wall above, ceiling above that:
  // a clean boundary) from one the model is torn about (a wardrobe front: wall and "object" in blobs)
  const votes = new Int32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let g = 1; g < 4; g++) if (pix[i * 4 + g] > pix[i * 4 + best]) best = g;
    votes[comp[i] * 4 + best]++;
  }
  const labels = new Uint8Array(n), big = n * 0.12;
  for (let i = 0; i < n; i++) {
    const c = comp[i];
    let best = 0;
    for (let g = 1; g < 4; g++) if (sum[c * 4 + g] > sum[c * 4 + best]) best = g;
    const conf = sum[c * 4 + best] / count[c], torn = votes[c * 4] / count[c];
    if (count[c] > big && torn < 0.25) {
      // a very large region may span two surfaces of the same colour: the pixel picks among the surfaces
      best = 1;
      for (let g = 2; g < 4; g++) if (pix[i * 4 + g] > pix[i * 4 + best]) best = g;
    } else if ((best === G.WALL || best === G.FLOOR) && (conf < 0.6 || torn > 0.25)) best = G.OTHER;
    labels[i] = best;
  }
  return labels;
}

// ---------------------------------------------------------------- panorama views
// Perspective views that together cover the sphere; the model only understands normal photos.
export function panoViewSpecs(dense = true) {
  const views = [];
  const rings = dense ? [[-55, 8, 100], [-8, 8, 95], [38, 8, 95]] : [[-50, 6, 110], [10, 6, 110]];
  for (const [pitch, n, fov] of rings) {
    for (let i = 0; i < n; i++) views.push({ yaw: (i * 360) / n + (pitch > 0 ? 180 / n : 0), pitch, fov });
  }
  return views;
}

function viewFrame(spec, S) {
  const yaw = (spec.yaw * Math.PI) / 180, pitch = (spec.pitch * Math.PI) / 180;
  return { cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch), f: S / 2 / Math.tan((spec.fov * Math.PI) / 360) };
}

// Render an S x S RGBA view out of an equirectangular RGBA image
export function renderPanoView(eq, W, H, spec, S) {
  const out = new Uint8ClampedArray(S * S * 4), F = viewFrame(spec, S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const cx = (i + 0.5 - S / 2) / F.f, cyv = -(j + 0.5 - S / 2) / F.f;
      // pitch about x, then yaw about y
      let x = cx, y = cyv * F.cp + F.sp, z = cyv * F.sp - F.cp;
      const x2 = x * F.cy - z * F.sy, z2 = x * F.sy + z * F.cy;
      const n = Math.hypot(x2, y, z2);
      const lon = Math.atan2(x2 / n, -z2 / n), lat = Math.asin(Math.max(-1, Math.min(1, y / n)));
      const u = ((lon / TAU + 0.5) * W) % W, v = (0.5 - lat / Math.PI) * H;
      bilinearRGBA(eq, W, H, u - 0.5, v - 0.5, out, (j * S + i) * 4, true);
    }
  }
  return out;
}

function bilinearRGBA(src, W, H, x, y, out, o, wrap) {
  let x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  let x1 = x0 + 1, y1 = y0 + 1;
  if (wrap) { x0 = ((x0 % W) + W) % W; x1 = ((x1 % W) + W) % W; } else { x0 = Math.max(0, Math.min(W - 1, x0)); x1 = Math.max(0, Math.min(W - 1, x1)); }
  y0 = Math.max(0, Math.min(H - 1, y0)); y1 = Math.max(0, Math.min(H - 1, y1));
  for (let c = 0; c < 4; c++) {
    const a = src[(y0 * W + x0) * 4 + c], b = src[(y0 * W + x1) * 4 + c], d = src[(y1 * W + x0) * 4 + c], e = src[(y1 * W + x1) * 4 + c];
    out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
  }
}

// Collects the views' group probabilities back onto the equirectangular grid
export function createPanoAccumulator(W, H) {
  const acc = new Float32Array(W * H * 4);
  const dirs = new Float32Array(W * H * 3), d = [0, 0, 0];
  const cam = { type: "pano", w: W, h: H };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    dirAt(cam, x + 0.5, y + 0.5, d);
    dirs.set(d, (y * W + x) * 3);
  }
  const p = [0, 0, 0, 0];
  return {
    add(spec, probs, L, S) {
      const F = viewFrame(spec, S), half = S / 2;
      for (let i = 0; i < W * H; i++) {
        const X = dirs[i * 3], Y = dirs[i * 3 + 1], Z = dirs[i * 3 + 2];
        // undo yaw, then pitch
        const x1 = X * F.cy + Z * F.sy, z1 = -X * F.sy + Z * F.cy;
        const y2 = Y * F.cp + z1 * F.sp, z2 = -Y * F.sp + z1 * F.cp;
        if (z2 >= -1e-3) continue;
        const px = half + (F.f * x1) / -z2, py = half - (F.f * y2) / -z2;
        if (px < 0 || py < 0 || px >= S || py >= S) continue;
        const rx = (px - half) / half, ry = (py - half) / half;
        const wgt = Math.max(0, 1 - 0.85 * (rx * rx + ry * ry)) + 1e-3;
        sampleProbs(probs, L, L, (px / S) * L, (py / S) * L, p);
        for (let g = 0; g < 4; g++) acc[i * 4 + g] += p[g] * wgt;
      }
    },
    labels() {
      const out = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) {
        let best = 0;
        for (let g = 1; g < 4; g++) if (acc[i * 4 + g] > acc[i * 4 + best]) best = g;
        out[i] = best;
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------- mask utilities
function boxBlur(src, w, h, r, wrapX) {
  // separable box blur, average over (2r+1)^2
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[row + idx(k, w, wrapX)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = s / n;
      s += src[row + idx(x + r + 1, w, wrapX)] - src[row + idx(x - r, w, wrapX)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.max(0, Math.min(h - 1, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
const idx = (x, w, wrap) => (wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x)));

function binary(labels, g) {
  const m = new Float32Array(labels.length);
  for (let i = 0; i < labels.length; i++) m[i] = labels[i] === g ? 1 : 0;
  return m;
}

// opening then closing: drops specks, fills hairline gaps
function smoothMask(m, w, h, r, wrap) {
  const er = (a) => { const b = boxBlur(a, w, h, r, wrap); for (let i = 0; i < b.length; i++) b[i] = b[i] > 0.999 ? 1 : 0; return b; };
  const di = (a) => { const b = boxBlur(a, w, h, r, wrap); for (let i = 0; i < b.length; i++) b[i] = b[i] > 0.001 ? 1 : 0; return b; };
  return er(di(di(er(m))));
}

function dropSmall(m, w, h, minArea, wrap) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    let top = 0, n = 0; const comp = [];
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top]; comp.push(i); n++;
      const x = i % w, y = (i / w) | 0;
      const nb = [y > 0 ? i - w : -1, y < h - 1 ? i + w : -1, x > 0 ? i - 1 : wrap ? i + w - 1 : -1, x < w - 1 ? i + 1 : wrap ? i - w + 1 : -1];
      for (const j of nb) if (j >= 0 && m[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
    }
    if (n < minArea) for (const i of comp) m[i] = 0;
  }
  return m;
}

export function cleanLabels(labelsIn, w, h, cam) {
  const wrap = cam.type === "pano";
  // nothing at or above eye level can be floor (lamps and ceilings get mistaken for it)
  const labels = labelsIn.slice(), d = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    dirAt(cam, w / 2, y + 0.5, d);
    if (cam.type === "pano" ? y < h * 0.52 : false) for (let x = 0; x < w; x++) { if (labels[y * w + x] === G.FLOOR) labels[y * w + x] = G.OTHER; }
    else if (cam.type !== "pano") for (let x = 0; x < w; x++) {
      if (labels[y * w + x] !== G.FLOOR) continue;
      dirAt(cam, x + 0.5, y + 0.5, d);
      if (d[1] > -0.02) labels[y * w + x] = G.OTHER;
    }
  }
  const r = Math.max(1, Math.round(w / 700));
  const out = new Uint8Array(labels.length);
  for (const g of [G.CEIL, G.WALL, G.FLOOR]) {
    const m = dropSmall(smoothMask(binary(labels, g), w, h, r, wrap), w, h, (w * h) / 2500, wrap);
    for (let i = 0; i < m.length; i++) if (m[i]) out[i] = g;
  }
  return out;
}

// ---------------------------------------------------------------- wall outline
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const ang = (x, z) => Math.atan2(x, -z); // azimuth, 0 = straight ahead (-z)

function contacts(labels, w, h, cam, camH) {
  const floorPts = [], ceilDirs = [], d = [0, 0, 0], gap = Math.max(2, Math.round(h / 250));
  const step = Math.max(1, Math.round(w / 1400));
  for (let x = 0; x < w; x += step) {
    // floor -> wall: the farthest floor pixel with wall right above it (furniture in between is skipped)
    for (let y = gap; y < h; y++) {
      if (labels[y * w + x] !== G.FLOOR) continue;
      let wall = false;
      for (let k = 1; k <= gap; k++) if (labels[(y - k) * w + x] === G.WALL) { wall = true; break; }
      if (!wall) continue;
      dirAt(cam, x + 0.5, y, d);
      if (d[1] < -0.03) {
        const t = camH / -d[1];
        floorPts.push({ x: d[0] * t, z: d[2] * t, col: x });
      }
      break;
    }
    // ceiling -> wall: the lowest ceiling pixel with wall right below it
    for (let y = h - 1 - gap; y >= 0; y--) {
      if (labels[y * w + x] !== G.CEIL) continue;
      let wall = false;
      for (let k = 1; k <= gap; k++) if (labels[(y + k) * w + x] === G.WALL) { wall = true; break; }
      if (!wall) continue;
      dirAt(cam, x + 0.5, y + 1, d);
      if (d[1] > 0.03) ceilDirs.push({ d: [...d], col: x });
      break;
    }
  }
  return { floorPts, ceilDirs };
}

function fitLine(pts) {
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p.x; cz += p.z; }
  cx /= pts.length; cz /= pts.length;
  let xx = 0, xz = 0, zz = 0;
  for (const p of pts) { const a = p.x - cx, b = p.z - cz; xx += a * a; xz += a * b; zz += b * b; }
  const th = 0.5 * Math.atan2(2 * xz, xx - zz);
  let dx = Math.cos(th), dz = Math.sin(th);
  // orient along the sequence
  const f = pts[0], l = pts[pts.length - 1];
  if ((l.x - f.x) * dx + (l.z - f.z) * dz < 0) { dx = -dx; dz = -dz; }
  return { cx, cz, dx, dz, pts };
}
function extent(L) {
  let t0 = Infinity, t1 = -Infinity;
  for (const p of L.pts) { const t = (p.x - L.cx) * L.dx + (p.z - L.cz) * L.dz; t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
  L.t0 = t0; L.t1 = t1;
  L.S = [L.cx + L.dx * t0, L.cz + L.dz * t0];
  L.E = [L.cx + L.dx * t1, L.cz + L.dz * t1];
  L.len = t1 - t0;
  return L;
}
function dp(pts, a, b, out) {
  const A = pts[a], B = pts[b];
  const vx = B.x - A.x, vz = B.z - A.z, len = Math.hypot(vx, vz) || 1e-9;
  let worst = -1, wd = 0;
  for (let i = a + 1; i < b; i++) {
    const d = Math.abs((pts[i].x - A.x) * vz - (pts[i].z - A.z) * vx) / len;
    if (d > wd) { wd = d; worst = i; }
  }
  const r = (Math.hypot(A.x, A.z) + Math.hypot(B.x, B.z)) / 2;
  if (worst > 0 && wd > 0.05 + 0.025 * r) { dp(pts, a, worst, out); dp(pts, worst, b, out); }
  else out.push([a, b]);
}

function intersect(L1, L2) {
  const den = L1.dx * L2.dz - L1.dz * L2.dx;
  if (Math.abs(den) < Math.sin((20 * Math.PI) / 180)) return null;
  const t = ((L2.cx - L1.cx) * L2.dz - (L2.cz - L1.cz) * L2.dx) / den;
  return [L1.cx + L1.dx * t, L1.cz + L1.dz * t];
}

// Ordered polyline (closed for panoramas) describing where the walls stand on the floor plane
export function wallOutline(points, closed, fixedAlpha = null) {
  if (points.length < 12) return null;
  // bin by azimuth and take medians to kill outliers
  const NB = 720, bins = Array.from({ length: NB }, () => []);
  for (const p of points) {
    const r = Math.hypot(p.x, p.z);
    if (r < 0.3 || r > 14) continue;
    const b = Math.floor(((ang(p.x, p.z) + Math.PI) / TAU) * NB) % NB;
    bins[b].push(p);
  }
  let seq = [];
  for (let b = 0; b < NB; b++) {
    if (!bins[b].length) continue;
    const r = median(bins[b].map((p) => Math.hypot(p.x, p.z)));
    const a = median(bins[b].map((p) => ang(p.x, p.z)));
    seq.push({ a, r });
  }
  if (seq.length < 8) return null;
  // median filter on r across neighbouring valid bins
  const sm = seq.map((_, i) => {
    const win = [];
    for (let k = -2; k <= 2; k++) {
      let j = i + k;
      if (closed) j = (j + seq.length) % seq.length; else if (j < 0 || j >= seq.length) continue;
      win.push(seq[j].r);
    }
    return median(win);
  });
  seq = seq.map((s, i) => ({ a: s.a, r: sm[i] }));
  // for a closed room start right after the biggest gap
  if (closed) {
    let gi = 0, gmax = -1;
    for (let i = 0; i < seq.length; i++) {
      const nx = seq[(i + 1) % seq.length].a + (i === seq.length - 1 ? TAU : 0);
      const gp = nx - seq[i].a;
      if (gp > gmax) { gmax = gp; gi = i; }
    }
    seq = [...seq.slice(gi + 1), ...seq.slice(0, gi + 1)];
  }
  const pts = seq.map((s) => ({ x: s.r * Math.sin(s.a), z: -s.r * Math.cos(s.a) }));

  const pieces = [];
  dp(pts, 0, pts.length - 1, pieces);
  let lines = pieces.filter(([a, b]) => b - a + 1 >= 5).map(([a, b]) => fitLine(pts.slice(a, b + 1)));
  if (!lines.length) return null;

  // merge neighbours that are the same wall
  for (let i = 0; i < lines.length - 1; ) {
    const A = lines[i], B = lines[i + 1];
    const dot = Math.abs(A.dx * B.dx + A.dz * B.dz);
    const off = Math.abs((B.cx - A.cx) * A.dz - (B.cz - A.cz) * A.dx);
    if (dot > Math.cos((10 * Math.PI) / 180) && off < 0.15) lines.splice(i, 2, fitLine([...A.pts, ...B.pts]));
    else i++;
  }

  // most rooms are rectangular: snap near-orthogonal walls to the dominant direction
  let sx = 0, sz = 0;
  for (const L of lines) { const w = L.pts.length, t = Math.atan2(L.dz, L.dx) * 4; sx += Math.cos(t) * w; sz += Math.sin(t) * w; }
  // the room's straight lines know the walls' direction better than the floor contacts do
  const alpha = fixedAlpha ?? Math.atan2(sz, sx) / 4;
  const snap = ((fixedAlpha != null ? 25 : 12) * Math.PI) / 180;
  for (const L of lines) {
    const t = Math.atan2(L.dz, L.dx);
    L.raw = t;
    extent(L);
    L.rawLen = L.len;
    const k = Math.round((t - alpha) / (Math.PI / 2));
    if (Math.abs(t - alpha - (k * Math.PI) / 2) < snap) {
      const s = alpha + (k * Math.PI) / 2;
      L.dx = Math.cos(s); L.dz = Math.sin(s);
    }
    extent(L);
  }

  // join consecutive walls at their corner, or bridge with a straight chord when they don't meet
  const V = [];
  const n = lines.length;
  const joins = closed ? n : n - 1;
  for (let i = 0; i < joins; i++) {
    const A = lines[i], B = lines[(i + 1) % n];
    const X = n > 1 ? intersect(A, B) : null;
    const reach = (P, Q) => Math.hypot(P[0] - Q[0], P[1] - Q[1]);
    const lim = (L) => Math.max(1.5, 0.35 * Math.hypot(L.cx, L.cz));
    if (X && reach(X, A.E) < lim(A) && reach(X, B.S) < lim(B)) V.push({ p: X, corner: true });
    else { V.push({ p: A.E }); V.push({ p: B.S }); }
  }
  if (!closed) {
    const F = lines[0], Lst = lines[n - 1];
    V.unshift({ p: [F.S[0] - F.dx * 10, F.S[1] - F.dz * 10] });
    V.push({ p: [Lst.E[0] + Lst.dx * 10, Lst.E[1] + Lst.dz * 10] });
  } else {
    if (n < 3) return null;
    const c = V.findIndex((v) => v.corner);
    if (c > 0) V.push(...V.splice(0, c)); // seam of the wall pattern sits in a corner
  }
  return { verts: V.map((v) => v.p), closed, alpha, lines };
}

// Ray-cast the outline from the camera: distance to the wall and position along it, per azimuth
export function outlineLUT(outline) {
  const lut = new Float32Array(LUT_N * 4);
  if (!outline) return lut;
  const V = outline.verts, segs = [];
  let acc = 0;
  const m = outline.closed ? V.length : V.length - 1;
  for (let i = 0; i < m; i++) {
    const A = V[i], B = V[(i + 1) % V.length];
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    segs.push({ A, B, len, s0: acc });
    acc += len;
  }
  for (let k = 0; k < LUT_N; k++) {
    const th = -Math.PI + ((k + 0.5) / LUT_N) * TAU;
    const ux = Math.sin(th), uz = -Math.cos(th);
    let best = Infinity, arc = 0;
    for (const s of segs) {
      const ex = s.B[0] - s.A[0], ez = s.B[1] - s.A[1];
      const den = ux * ez - uz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (s.A[0] * ez - s.A[1] * ex) / den;
      const v = (s.A[0] * uz - s.A[1] * ux) / den;
      if (t > 0.05 && v >= 0 && v <= 1 && t < best) { best = t; arc = s.s0 + v * s.len; }
    }
    if (best < Infinity) { lut[k * 4] = best; lut[k * 4 + 1] = arc; }
  }
  return lut;
}

// ---------------------------------------------------------------- full analysis
// labels: Uint8Array w*h of G.*; rgba: the image at the same size
export function buildRoom(labelsRaw, rgba, w, h, cam, { camH = 1.6, autoPitch = false, hfov = null } = {}) {
  let est = null;
  if (autoPitch && cam.type === "photo") {
    // lens, tilt and wall direction from the photo's straight lines (door frames, corners, tile joints)
    est = cameraFromLines(lineSegments(rgba, w, h), w, h, { hfov });
    const c2 = est && { ...cam, fpx: est.fpx, pitch: est.pitch, roll: est.roll, alpha: est.alpha };
    if (est && est.vLen > 0.4 * Math.max(w, h) && tiltFits(labelsRaw, w, h, c2)) cam = c2;
    else {
      if (hfov) cam = { ...cam, fpx: Math.max(w, h) / 2 / Math.tan((hfov * Math.PI) / 360) };
      est = null;
    }
  }
  const labels = cleanLabels(labelsRaw, w, h, cam);
  if (autoPitch && cam.type === "photo" && !est) cam = { ...cam, pitch: estimatePitch(labels, w, h, cam, camH) };
  const geo = roomGeometry(labels, w, h, cam, camH);
  const mask = shadingMask(labels, rgba, w, h, cam.type === "pano");
  return { labels, mask, cam, ...geo };
}

// A tilt read from the photo's lines can be far out (a staircase, a sloped ceiling, strong patterns). It must
// keep the floor the model found below eye level and the ceiling above it, or it is not used.
function tiltFits(labels, w, h, cam) {
  const d = [0, 0, 0];
  let fN = 0, fUp = 0, cN = 0, cDown = 0;
  for (let y = 1; y < h; y += 4) for (let x = 1; x < w; x += 4) {
    const g = labels[y * w + x];
    if (g !== G.FLOOR && g !== G.CEIL) continue;
    dirAt(cam, x + 0.5, y + 0.5, d);
    if (g === G.FLOOR) { fN++; if (d[1] > 0.02) fUp++; } else { cN++; if (d[1] < -0.02) cDown++; }
  }
  return fUp <= fN * 0.2 && cDown <= cN * 0.2;
}

// Photos: the tilt that makes neighbouring walls meet closest to a right angle
export function estimatePitch(labels, w, h, cam, camH) {
  let best = cam.pitch, bestScore = Infinity;
  for (let deg = -42; deg <= 16; deg += 2) {
    const c = { ...cam, pitch: (deg * Math.PI) / 180 };
    const { floorPts } = contacts(labels, w, h, c, camH);
    const o = wallOutline(floorPts, false);
    if (!o || o.lines.length < 2) continue;
    let s = 0, n = 0;
    for (let i = 0; i < o.lines.length - 1; i++) {
      const A = o.lines[i], B = o.lines[i + 1];
      if (A.rawLen < 0.6 || B.rawLen < 0.6) continue;
      let d = Math.abs(A.raw - B.raw) % Math.PI;
      d = Math.abs(d - Math.PI / 2);
      const wgt = Math.min(A.rawLen, B.rawLen);
      s += d * wgt; n += wgt;
    }
    if (n > 0 && s / n < bestScore) { bestScore = s / n; best = c.pitch; }
  }
  return best;
}

// Wall outline + floor grid placement. Cheap enough to redo when the visitor adjusts tilt or scale.
export function roomGeometry(labels, w, h, cam, camH) {
  const closed = cam.type === "pano";

  // where floor and ceiling meet the walls
  const { floorPts, ceilDirs } = contacts(labels, w, h, cam, camH);
  // ceiling height from columns that show both contacts
  const byCol = new Map(floorPts.map((p) => [p.col, p]));
  const hs = [];
  for (const c of ceilDirs) {
    const f = byCol.get(c.col);
    if (!f) continue;
    const hz = Math.hypot(c.d[0], c.d[2]);
    hs.push(camH + Math.hypot(f.x, f.z) * (c.d[1] / hz));
  }
  let ceilH = hs.length >= 5 ? median(hs) : 2.8;
  ceilH = Math.max(2.3, Math.min(6, ceilH));
  const pts = floorPts.map((p) => ({ x: p.x, z: p.z }));
  for (const c of ceilDirs) {
    const t = (ceilH - camH) / c.d[1];
    pts.push({ x: c.d[0] * t, z: c.d[2] * t });
  }
  let outline = wallOutline(pts, closed, closed ? null : cam.alpha ?? null);
  if (!outline && !closed && cam.alpha != null && labels.some((v) => v === G.WALL)) {
    // walls but no visible foot: stand one square to the room 3 m ahead, so the tiles still follow its lines
    const a = cam.alpha, cands = [a, a + Math.PI / 2];
    const t = cands.reduce((p, q) => (Math.abs(Math.cos(q)) > Math.abs(Math.cos(p)) ? q : p)); // most across the view
    const dx = Math.cos(t), dz = Math.sin(t), D = 3;
    const nx = -dz, nz = dx, sg = nz > 0 ? -1 : 1; // the wall's foot, 3 m ahead of the camera
    const cx = nx * D * sg, cz = nz * D * sg;
    outline = { verts: [[cx - dx * 12, cz - dz * 12], [cx + dx * 12, cz + dz * 12]], closed: false, alpha: a, lines: [{ len: 24, S: [cx - dx * 12, cz - dz * 12] }] };
  }
  const lut = outlineLUT(outline);

  // floor tile grid follows the walls; grout starts at the longest wall
  let floorRot = 0, floorOrigin = [0, 0];
  if (outline) {
    floorRot = -outline.alpha;
    const L = outline.lines.reduce((a, b) => (b.len > a.len ? b : a));
    const c = Math.cos(floorRot), s = Math.sin(floorRot);
    floorOrigin = [c * L.S[0] - s * L.S[1], s * L.S[0] + c * L.S[1]];
  }
  return { lut, camH, ceilH, floorRot, floorOrigin, hasWalls: !!outline, outline: outline && outline.verts };
}

// RGBA mask: R floor coverage, B wall coverage, G the surface's lighting (128 = its average)
export function shadingMask(labels, rgba, w, h, wrap) {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
  const R = Math.max(3, Math.round(w * (wrap ? 0.006 : 0.012)));
  const mask = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { mask[i * 4 + 1] = 128; mask[i * 4 + 3] = 255; }
  for (const [g, ch] of [[G.FLOOR, 0], [G.WALL, 2]]) {
    const m = binary(labels, g);
    let area = 0, sum = 0;
    const lm = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { lm[i] = lum[i] * m[i]; area += m[i]; sum += lm[i]; }
    if (area < 50) continue;
    const mean = sum / area;
    let num = boxBlur(boxBlur(lm, w, h, R, wrap), w, h, R, wrap);
    let den = boxBlur(boxBlur(m, w, h, R, wrap), w, h, R, wrap);
    const soft = boxBlur(m, w, h, 1, wrap);
    for (let i = 0; i < w * h; i++) {
      mask[i * 4 + ch] = soft[i] * 255;
      if (m[i]) {
        const shade = den[i] > 0.02 ? num[i] / den[i] / mean : 1;
        mask[i * 4 + 1] = Math.max(0.15, Math.min(1.95, shade)) * 127.5;
      }
    }
  }
  return refineMask(mask, rgba, w, h, wrap);
}

// Guided filter (He et al.) on the floor and wall channels, with the photo's brightness as the guide:
// the model's blobby outlines are pulled onto the real edges of lamps, frames, furniture.
export function refineMask(mask, rgba, w, h, wrap, { radius, eps = 0.0005 } = {}) {
  const n = w * h, r = radius ?? Math.max(2, Math.round(w / 450));
  const I = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    I[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
    II[i] = I[i] * I[i];
  }
  const bb = (a) => boxBlur(a, w, h, r, wrap);
  const mI = bb(I), mII = bb(II);
  const p = new Float32Array(n), Ip = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
  for (const ch of [0, 2]) {
    let any = false;
    for (let i = 0; i < n; i++) { p[i] = mask[i * 4 + ch] / 255; Ip[i] = I[i] * p[i]; if (p[i] > 0) any = true; }
    if (!any) continue;
    const mp = bb(p), mIp = bb(Ip);
    for (let i = 0; i < n; i++) {
      const a = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps);
      A[i] = a; B[i] = mp[i] - a * mI[i];
    }
    const mA = bb(A), mB = bb(B);
    for (let i = 0; i < n; i++) {
      const q = mA[i] * I[i] + mB[i];
      const t = Math.max(0, Math.min(1, (q - 0.28) / 0.44)); // crisp, but anti-aliased
      mask[i * 4 + ch] = t * t * (3 - 2 * t) * 255;
    }
  }
  for (let i = 0; i < n; i++) {
    const s = mask[i * 4] + mask[i * 4 + 2];
    if (s > 255) { mask[i * 4] *= 255 / s; mask[i * 4 + 2] *= 255 / s; }
  }
  return mask;
}
