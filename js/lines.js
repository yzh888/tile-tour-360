// Straight lines in a photo and the camera they imply: which way is up (pitch and roll), the lens (focal
// length) and the direction of the walls. Rooms are boxes, so door frames, wall corners and tile joints line
// up with three square directions; finding those makes the tiles sit in true perspective, the way room
// visualiser apps do it. No DOM: plain typed arrays, shared by the browser and the Node tools.

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- line segments
// A small region-growing detector in the spirit of LSD (Grompone von Gioi et al.): pixels whose edges point
// the same way are grown into a region, and regions that fill a thin rectangle become segments.
export function lineSegments(rgba, w, h, { minLen = Math.max(w, h) * 0.035, tol = 22.5 * DEG } = {}) {
  const n = w * h, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  // light blur against sensor noise and JPEG blocks
  const b = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    b[i] = (4 * g[i] + 2 * (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) + g[i - w - 1] + g[i - w + 1] + g[i + w - 1] + g[i + w + 1]) / 16;
  }
  const mag = new Float32Array(n), ang = new Float32Array(n);
  const rho = 4.5;
  const NB = 1024;
  let maxM = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    const gx = (b[i - w + 1] + 2 * b[i + 1] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - 1] - b[i + w - 1]) / 8;
    const gy = (b[i + w - 1] + 2 * b[i + w] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - w] - b[i - w + 1]) / 8;
    const m = Math.hypot(gx, gy);
    mag[i] = m;
    ang[i] = Math.atan2(gx, -gy); // along the edge, with the edge's polarity
    if (m > maxM) maxM = m;
  }
  // seeds from strongest to weakest (bucket sort)
  const count = new Int32Array(NB + 1);
  const bin = (m) => Math.min(NB - 1, Math.floor((m / (maxM + 1e-6)) * NB));
  for (let i = 0; i < n; i++) if (mag[i] > rho) count[bin(mag[i])]++;
  const start = new Int32Array(NB + 1);
  for (let k = NB - 1, acc = 0; k >= 0; k--) { start[k] = acc; acc += count[k]; }
  const order = new Int32Array(start[0] + count[0]);
  const fill = start.slice();
  for (let i = 0; i < n; i++) if (mag[i] > rho) order[fill[bin(mag[i])]++] = i;

  const used = new Uint8Array(n), reg = new Int32Array(n), segs = [];
  const cosTol = Math.cos(tol);
  for (const seed of order) {
    if (used[seed]) continue;
    let sx = Math.cos(ang[seed]), sy = Math.sin(ang[seed]), th = ang[seed];
    let cth = sx, sth = sy, len = 0;
    reg[len++] = seed; used[seed] = 1;
    for (let k = 0; k < len; k++) {
      const i = reg[k], x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 2 || yy < 2 || xx >= w - 2 || yy >= h - 2) continue;
        const j = yy * w + xx;
        if (used[j] || mag[j] <= rho) continue;
        if (Math.cos(ang[j]) * cth + Math.sin(ang[j]) * sth < cosTol) continue;
        used[j] = 1; reg[len++] = j;
        sx += Math.cos(ang[j]); sy += Math.sin(ang[j]);
        th = Math.atan2(sy, sx); cth = Math.cos(th); sth = Math.sin(th);
      }
    }
    if (len < minLen * 0.6) continue;
    // the region's rectangle: centre and main axis from its magnitude-weighted inertia
    let W = 0, cx = 0, cy = 0;
    for (let k = 0; k < len; k++) { const i = reg[k], m = mag[i]; W += m; cx += (i % w) * m; cy += ((i / w) | 0) * m; }
    cx /= W; cy /= W;
    let xx = 0, xy = 0, yy = 0;
    for (let k = 0; k < len; k++) {
      const i = reg[k], m = mag[i], ax = (i % w) - cx, ay = ((i / w) | 0) - cy;
      xx += ax * ax * m; xy += ax * ay * m; yy += ay * ay * m;
    }
    const t = 0.5 * Math.atan2(2 * xy, xx - yy), dx = Math.cos(t), dy = Math.sin(t);
    let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (let k = 0; k < len; k++) {
      const i = reg[k], ax = (i % w) - cx, ay = ((i / w) | 0) - cy;
      const l = ax * dx + ay * dy, q = -ax * dy + ay * dx;
      if (l < l0) l0 = l; if (l > l1) l1 = l; if (q < w0) w0 = q; if (q > w1) w1 = q;
    }
    const L = l1 - l0, Wd = w1 - w0 + 1;
    if (L < minLen || Wd > Math.max(4, L * 0.08) || len / (L * Wd) < 0.45) continue;
    segs.push({ x1: cx + dx * l0, y1: cy + dy * l0, x2: cx + dx * l1, y2: cy + dy * l1, len: L });
  }
  return segs;
}

// ---------------------------------------------------------------- camera from the lines
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// smallest eigenvector of a symmetric 3x3 matrix (inverse power iteration on M + eps I)
function smallestEig(M, guess) {
  const e = 1e-9 * (M[0] + M[4] + M[8] + 1e-12);
  const A = [M[0] + e, M[1], M[2], M[3], M[4] + e, M[5], M[6], M[7], M[8] + e];
  const det = A[0] * (A[4] * A[8] - A[5] * A[7]) - A[1] * (A[3] * A[8] - A[5] * A[6]) + A[2] * (A[3] * A[7] - A[4] * A[6]);
  if (Math.abs(det) < 1e-30) return guess;
  const inv = [
    (A[4] * A[8] - A[5] * A[7]) / det, (A[2] * A[7] - A[1] * A[8]) / det, (A[1] * A[5] - A[2] * A[4]) / det,
    (A[5] * A[6] - A[3] * A[8]) / det, (A[0] * A[8] - A[2] * A[6]) / det, (A[2] * A[3] - A[0] * A[5]) / det,
    (A[3] * A[7] - A[4] * A[6]) / det, (A[1] * A[6] - A[0] * A[7]) / det, (A[0] * A[4] - A[1] * A[3]) / det,
  ];
  let v = guess;
  for (let k = 0; k < 30; k++) v = unit([inv[0] * v[0] + inv[1] * v[1] + inv[2] * v[2], inv[3] * v[0] + inv[4] * v[1] + inv[5] * v[2], inv[6] * v[0] + inv[7] * v[1] + inv[8] * v[2]]);
  return v;
}

// Each segment and the camera centre span a plane; a vanishing direction lies in the planes of all its lines.
function normalsFor(segs, w, h, f) {
  return segs.map((s) => unit(cross([(s.x1 - w / 2) / f, -(s.y1 - h / 2) / f, -1], [(s.x2 - w / 2) / f, -(s.y2 - h / 2) / f, -1])));
}

// up direction in camera space from lines that look roughly vertical
function verticalVP(segs, N) {
  const cand = [];
  segs.forEach((s, i) => {
    const a = Math.abs(Math.atan2(s.x2 - s.x1, s.y2 - s.y1));
    const off = Math.min(a, Math.PI - a);
    if (off < 25 * DEG) cand.push(i);
  });
  if (cand.length < 2) return null;
  const inl = Math.sin(1.2 * DEG);
  const score = (v) => { let sc = 0; for (const i of cand) if (Math.abs(dot(N[i], v)) < inl) sc += segs[i].len; return sc; };
  // hypotheses from pairs of the longest candidates
  const top = [...cand].sort((a, b) => segs[b].len - segs[a].len).slice(0, 28);
  let best = [0, 1, 0], bestS = score(best);
  for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) {
    let v = unit(cross(N[top[a]], N[top[b]]));
    if (!isFinite(v[0])) continue;
    if (v[1] < 0) v = [-v[0], -v[1], -v[2]];
    if (v[1] < 0.6) continue; // no more than ~53 degrees of tilt
    const sc = score(v);
    if (sc > bestS) { bestS = sc; best = v; }
  }
  // least squares on the inliers
  for (let it = 0; it < 3; it++) {
    const M = new Array(9).fill(0);
    for (const i of cand) {
      if (Math.abs(dot(N[i], best)) > inl * 1.5) continue;
      const n = N[i], wgt = segs[i].len;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r * 3 + c] += wgt * n[r] * n[c];
    }
    let v = smallestEig(M, best);
    if (v[1] < 0) v = [-v[0], -v[1], -v[2]];
    best = v;
  }
  return { up: best, len: score(best), inliers: new Set(cand.filter((i) => Math.abs(dot(N[i], best)) < inl)) };
}

// camera-space up (vx, vy, vz) -> pitch and roll of dirAt's camera
function tiltFromUp(v) {
  return { pitch: Math.atan2(-v[2], Math.hypot(v[0], v[1])), roll: Math.atan2(v[0], v[1]) };
}
// camera vector -> level world frame (same rotation as dirAt)
function toWorld(v, pitch, roll) {
  const cr = Math.cos(roll), sr = Math.sin(roll), c = Math.cos(pitch), s = Math.sin(pitch);
  const x = v[0] * cr - v[1] * sr, y = v[0] * sr + v[1] * cr, z = v[2];
  return [x, y * c - z * s, y * s + z * c];
}

// Horizontal lines: the angle of their direction on the floor plane. Box rooms give two families 90 degrees
// apart, so angles are folded onto a quarter turn and the sharpest peak is the room's orientation.
function wallDirection(segs, N, skip, pitch, roll) {
  const NB = 360, hist = new Float32Array(NB), samples = [];
  segs.forEach((s, i) => {
    if (skip.has(i)) return;
    const n = toWorld(N[i], pitch, roll);
    const hz = Math.hypot(n[0], n[2]);
    if (hz < 0.35) return; // a line through the horizon: could point anywhere
    const th = Math.atan2(-n[0], n[2]); // direction (cos th, 0, sin th) lies in the plane
    const q = ((th % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    const wgt = s.len * hz * hz;
    samples.push([q, wgt]);
    hist[Math.floor((q / (Math.PI / 2)) * NB) % NB] += wgt;
  });
  if (!samples.length) return null;
  // peak of a circular +-1.5 degree window
  const win = 3;
  let bi = 0, bv = -1;
  for (let k = 0; k < NB; k++) {
    let v = 0;
    for (let d = -win; d <= win; d++) v += hist[(k + d + NB) % NB];
    if (v > bv) { bv = v; bi = k; }
  }
  // refine: circular mean of the samples near the peak
  const c0 = ((bi + 0.5) / NB) * (Math.PI / 2);
  let sx = 0, sy = 0, sw = 0;
  for (const [q, wgt] of samples) {
    let d = q - c0;
    d -= Math.round(d / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(d) < 2 * DEG) { sx += Math.cos(4 * q) * wgt; sy += Math.sin(4 * q) * wgt; sw += wgt; }
  }
  const alpha = sw > 0 ? Math.atan2(sy, sx) / 4 : c0;
  return { alpha, len: sw };
}

// Focal length (pixels), pitch, roll and wall direction for a photo. hfov (degrees across the long side)
// comes from the photo's EXIF when known; otherwise lenses from 45 to 110 degrees are tried and the one that
// makes the room's lines meet most squarely wins.
export function cameraFromLines(segs, w, h, { hfov = null } = {}) {
  const long = Math.max(w, h);
  const fovs = hfov ? [hfov] : [];
  if (!hfov) for (let a = 45; a <= 110; a += 2.5) fovs.push(a);
  const DEF = 69; // the usual phone main camera
  if (!hfov) fovs.push(DEF);
  const fit = (fov) => {
    const f = long / 2 / Math.tan((fov * DEG) / 2);
    const N = normalsFor(segs, w, h, f);
    const V = verticalVP(segs, N);
    if (!V) return null;
    const { pitch, roll } = tiltFromUp(V.up);
    const H = wallDirection(segs, N, V.inliers, pitch, roll);
    return { fov, fpx: f, pitch, roll, alpha: H ? H.alpha : null, vLen: V.len, hLen: H ? H.len : 0, score: V.len + (H ? H.len : 0) };
  };
  const all = fovs.map(fit).filter(Boolean);
  if (!all.length) return null;
  if (hfov) return all[0];
  // another lens only when the lines clearly say so: a real peak, not a slope running off the range
  const def = all.find((c) => c.fov === DEF);
  const best = all.reduce((a, b) => (b.score > a.score ? b : a));
  const edge = best.fov <= fovs[0] || best.fov >= 110;
  if (!def || (!edge && best.hLen > 1.35 * def.hLen && best.hLen > 0.4 * Math.max(w, h))) return best;
  return def;
}

// 35 mm-equivalent focal length from a JPEG's EXIF -> field of view across the long side (degrees), or null
export function exifHfov(buf, aspect) {
  try {
    const d = new DataView(buf);
    if (d.getUint16(0) !== 0xffd8) return null;
    let p = 2;
    while (p + 4 < d.byteLength) {
      const marker = d.getUint16(p), size = d.getUint16(p + 2);
      if (marker === 0xffe1 && d.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = d.getUint16(t) === 0x4949;
        const u16 = (o) => d.getUint16(t + o, le), u32 = (o) => d.getUint32(t + o, le);
        const find = (ifd, tag) => {
          const cnt = u16(ifd);
          for (let k = 0; k < cnt; k++) { const e = ifd + 2 + k * 12; if (u16(e) === tag) return e; }
          return -1;
        };
        const ptr = find(u32(4), 0x8769);
        if (ptr < 0) return null;
        const e = find(u32(ptr + 8), 0xa405);
        if (e < 0) return null;
        const f35 = u16(e + 8);
        if (!f35 || f35 < 8 || f35 > 200) return null;
        const a = Math.max(aspect, 1 / aspect);
        const longMm = (43.27 * a) / Math.hypot(a, 1);
        return (2 * Math.atan(longMm / 2 / f35)) / DEG;
      }
      if ((marker & 0xff00) !== 0xff00) return null;
      p += 2 + size;
    }
  } catch (e) { /* not a JPEG with EXIF */ }
  return null;
}
