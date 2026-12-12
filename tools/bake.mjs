// Offline light baking, step 2: path traces the light that reaches the floor, walls and ceiling of a show room
// (daylight through the windows, the view outside, the cove glow, and up to two bounces including the sun's)
// and writes it as a light map atlas: lightmaps/<id>.png + lightmaps/<id>.json. The direct sun is left out
// because the page draws it live, with sharp shadows. Input: the dump from tools/bake-export.js.
//
//   cd tools && node bake.mjs <dump.bin> [samples]
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const D = 20; // texels per metre
const PAD = 3;
const T = 0.2; // wall thickness, as in room.js
// share of the ceiling fill light the page keeps live (so furniture still gets it); the rest is baked,
// with its shadows, into the walls, floor and ceiling. Its bounces are baked in full.
const FILL_KEEP = 0.3;

function parse(buf) {
  const hl = buf.readUInt32LE(0);
  const meta = JSON.parse(buf.subarray(4, 4 + hl).toString("utf8"));
  let o = 4 + hl;
  const copy = (Type, n) => { const b = Buffer.from(buf.subarray(o, o + n * Type.BYTES_PER_ELEMENT)); o += n * Type.BYTES_PER_ELEMENT; return new Type(b.buffer, b.byteOffset, n); };
  const tris = copy(Float32Array, meta.tris * 9), tm = copy(Uint16Array, meta.tris), bg = copy(Float32Array, 64 * 32 * 3);
  return { meta, tris, tm, bg };
}

function walls(w, d) {
  return {
    N: { s: [0, 0, 0], U: [1, 0, 0], N: [0, 0, 1], L: w },
    E: { s: [w, 0, 0], U: [0, 0, 1], N: [-1, 0, 0], L: d },
    S: { s: [w, 0, d], U: [-1, 0, 0], N: [0, 0, -1], L: w },
    W: { s: [0, 0, d], U: [0, 0, -1], N: [1, 0, 0], L: d },
  };
}

// atlas: floor F, ceiling C, walls N E S W, packed on shelves
function layout({ w, d, h }) {
  const items = [["F", w, d], ["C", w, d], ["N", w, h], ["S", w, h], ["E", d, h], ["W", d, h]]
    .map(([k, a, b]) => ({ k, rw: Math.ceil(a * D), rh: Math.ceil(b * D) }));
  const AW = 256;
  let x = PAD, y = PAD, rowH = 0;
  const regions = {};
  for (const it of items) {
    if (x + it.rw + PAD > AW) { x = PAD; y += rowH + 2 * PAD; rowH = 0; }
    regions[it.k] = { x, y, w: it.rw, h: it.rh };
    x += it.rw + 2 * PAD; rowH = Math.max(rowH, it.rh);
  }
  const AH = Math.ceil((y + rowH + PAD) / 4) * 4;
  return { AW, AH, regions };
}

// texel -> point and normal on its surface, or null inside a door or window
function texelPoint(key, s, t, size, W, openings) {
  const { w, d, h } = size;
  if (key === "F") return { p: [s * w, 0, t * d], n: [0, 1, 0] };
  if (key === "C") return { p: [s * w, h, t * d], n: [0, -1, 0] };
  const F = W[key], u = s * F.L, y = t * h;
  for (const [u0, u1, y0, y1] of openings[key] || []) if (u > u0 - 0.01 && u < u1 + 0.01 && y > y0 - 0.01 && y < y1 + 0.01) return null;
  return { p: [F.s[0] + F.U[0] * u, y, F.s[2] + F.U[2] * u], n: F.N };
}

if (isMainThread) {
  const [file, samplesArg] = process.argv.slice(2);
  const S = +(samplesArg || 256);
  const buf = readFileSync(file);
  const { meta } = parse(buf);
  const lay = layout(meta.size);
  const jobs = [];
  for (const [k, r] of Object.entries(lay.regions)) for (let j = 0; j < r.h; j++) jobs.push([k, j]);
  const N = Math.max(1, cpus().length - 1), t0 = Date.now();
  const E = new Float32Array(lay.AW * lay.AH * 3), valid = new Uint8Array(lay.AW * lay.AH);
  let done = 0;
  await Promise.all(Array.from({ length: N }, (_, wi) => new Promise((res, rej) => {
    const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { buf, jobs: jobs.filter((_, i) => i % N === wi), lay, S } });
    wk.on("message", (m) => {
      if (m.row) {
        const r = lay.regions[m.k];
        for (let i = 0; i < r.w; i++) {
          const a = (r.y + m.j) * lay.AW + r.x + i;
          if (!m.valid[i]) continue;
          valid[a] = 1;
          for (let c = 0; c < 3; c++) E[a * 3 + c] = m.row[i * 3 + c];
        }
        if (++done % 50 === 0) process.stderr.write(`\r${meta.id}: ${Math.round((done / jobs.length) * 100)}%`);
      } else res();
    });
    wk.on("error", rej);
  })));
  console.error(`\r${meta.id}: traced in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

  // denoise: a small blur inside each surface (only over texels of that surface), then fill the
  // padding and the openings from their neighbours so filtering never pulls in black
  const out = new Float32Array(E.length), AW = lay.AW;
  for (const r of Object.values(lay.regions)) {
    const tmp = new Float32Array(r.w * r.h * 4);
    const R = 2, wgt = (dx, dy) => Math.exp(-(dx * dx + dy * dy) / (2 * 1.3 * 1.3));
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      let s0 = 0, s1 = 0, s2 = 0, sw = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const ii = i + dx, jj = j + dy;
        if (ii < 0 || jj < 0 || ii >= r.w || jj >= r.h) continue;
        const a = (r.y + jj) * AW + r.x + ii;
        if (!valid[a]) continue;
        const k = wgt(dx, dy);
        s0 += E[a * 3] * k; s1 += E[a * 3 + 1] * k; s2 += E[a * 3 + 2] * k; sw += k;
      }
      const b = (j * r.w + i) * 4;
      if (sw > 0) { tmp[b] = s0 / sw; tmp[b + 1] = s1 / sw; tmp[b + 2] = s2 / sw; tmp[b + 3] = 1; }
    }
    // fill gaps (openings) and a PAD ring around the region by repeated neighbour averaging
    const X0 = r.x - PAD, Y0 = r.y - PAD, RW = r.w + 2 * PAD, RH = r.h + 2 * PAD;
    let cur = new Float32Array(RW * RH * 4);
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) for (let c = 0; c < 4; c++) cur[((j + PAD) * RW + i + PAD) * 4 + c] = tmp[(j * r.w + i) * 4 + c];
    for (let it = 0; it < 40; it++) {
      const nxt = cur.slice();
      let missing = 0;
      for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
        const b = (j * RW + i) * 4;
        if (cur[b + 3]) continue;
        let s0 = 0, s1 = 0, s2 = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + dx, jj = j + dy;
          if (ii < 0 || jj < 0 || ii >= RW || jj >= RH) continue;
          const q = (jj * RW + ii) * 4;
          if (!cur[q + 3]) continue;
          s0 += cur[q]; s1 += cur[q + 1]; s2 += cur[q + 2]; n++;
        }
        if (n) { nxt[b] = s0 / n; nxt[b + 1] = s1 / n; nxt[b + 2] = s2 / n; nxt[b + 3] = 1; } else missing++;
      }
      cur = nxt;
      if (!missing) break;
    }
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const a = (Y0 + j) * AW + X0 + i, b = (j * RW + i) * 4;
      for (let c = 0; c < 3; c++) out[a * 3 + c] = cur[b + c];
    }
  }
  // 8-bit, sRGB curve, scaled so the brightest 0.5 % clip
  const lum = [];
  for (let a = 0; a < AW * lay.AH; a++) if (valid[a]) lum.push(Math.max(out[a * 3], out[a * 3 + 1], out[a * 3 + 2]));
  lum.sort((x, y) => x - y);
  const scale = lum[Math.floor(lum.length * 0.995)] || 1;
  const enc = (v) => { v = Math.max(0, Math.min(1, v / scale)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
  const px = Buffer.alloc(AW * lay.AH * 3);
  for (let a = 0; a < AW * lay.AH * 3; a++) px[a] = enc(out[a]);
  const require = (await import("node:module")).createRequire(import.meta.url);
  const sharp = require("sharp");
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "lightmaps");
  mkdirSync(dir, { recursive: true });
  await sharp(px, { raw: { width: AW, height: lay.AH, channels: 3 } }).png({ compressionLevel: 9 }).toFile(join(dir, `${meta.id}.png`));
  const med = lum[lum.length >> 1];
  writeFileSync(join(dir, `${meta.id}.json`), JSON.stringify({ size: meta.size, scale: +scale.toFixed(4), median: +med.toFixed(4), fillKeep: FILL_KEEP, atlas: [AW, lay.AH], regions: lay.regions, samples: S }));
  console.log(`${meta.id}: ${AW}x${lay.AH}, irradiance median ${med.toFixed(3)}, scale ${scale.toFixed(3)}`);
} else {
  // ---------------------------------------------------------------- worker: trace its rows
  const THREE = await import("three");
  const { MeshBVH } = await import("three-mesh-bvh");
  const { buf, jobs, lay, S } = workerData;
  const { meta, tris, tm, bg } = parse(Buffer.from(buf));
  const { w, d, h } = meta.size;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(tris, 3));
  const bvh = new MeshBVH(geo, { maxLeafSize: 8 });
  const mats = meta.mats, sun = meta.sun, W = walls(w, d);
  const ray = new THREE.Ray(), o3 = new THREE.Vector3(), d3 = new THREE.Vector3();
  const sunDir = sun && new THREE.Vector3(...sun.dir);
  const sunE = sun && sun.color.map((c) => c * sun.intensity);
  const fN = new Float32Array(meta.tris * 3);
  for (let f = 0; f < meta.tris; f++) {
    const b = f * 9;
    const ax = tris[b + 3] - tris[b], ay = tris[b + 4] - tris[b + 1], az = tris[b + 5] - tris[b + 2];
    const bx = tris[b + 6] - tris[b], by = tris[b + 7] - tris[b + 1], bz = tris[b + 8] - tris[b + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; // a degenerate triangle keeps a zero normal and absorbs
    fN[f * 3] = nx / l; fN[f * 3 + 1] = ny / l; fN[f * 3 + 2] = nz / l;
  }
  const sky = (x, y, z, out) => {
    const u = Math.atan2(z, x) / (2 * Math.PI) + 0.5, v = Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5;
    const col = Math.min(63, Math.floor(u * 64)), row = Math.min(31, Math.floor((1 - v) * 32)), i = (row * 64 + col) * 3;
    // brightness of the view only, slightly cool: the park's green would tint the whole room
    const L = 0.2126 * bg[i] + 0.7152 * bg[i + 1] + 0.0722 * bg[i + 2];
    out[0] = L * 0.96; out[1] = L; out[2] = L * 1.05;
  };
  const hit = (ox, oy, oz, dx, dy, dz) => {
    o3.set(ox, oy, oz); d3.set(dx, dy, dz); ray.set(o3, d3);
    return bvh.raycastFirst(ray, THREE.DoubleSide, 1e-4, 50);
  };
  const outside = (p) => p.x < -T - 0.05 || p.x > w + T + 0.05 || p.z < -T - 0.05 || p.z > d + T + 0.05 || p.y > h + 0.5;
  // cosine-weighted direction around n
  const cosDir = (n, out) => {
    const r1 = Math.random(), r2 = Math.random(), r = Math.sqrt(r1), phi = 2 * Math.PI * r2;
    const x = r * Math.cos(phi), y = r * Math.sin(phi), z = Math.sqrt(1 - r1);
    const [nx, ny, nz] = n;
    const ax = Math.abs(nx) > 0.9 ? [0, 1, 0] : [1, 0, 0];
    let tx = ay(ax, n, 0), ty = ay(ax, n, 1), tz = ay(ax, n, 2);
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    out[0] = tx * x + bx * y + nx * z; out[1] = ty * x + by * y + ny * z; out[2] = tz * x + bz * y + nz * z;
  };
  function ay(a, n, k) { // (a x n)[k]
    return k === 0 ? a[1] * n[2] - a[2] * n[1] : k === 1 ? a[2] * n[0] - a[0] * n[2] : a[0] * n[1] - a[1] * n[0];
  }
  const MAXD = 3, tmpC = [0, 0, 0];
  const fl = meta.fill, flE = fl.color.map((c) => c * fl.intensity);
  // irradiance at p (normal n) straight from the fill light, if it can see it
  function fillAt(p, n, out, k) {
    const dx = fl.pos[0] - p[0], dy = fl.pos[1] - p[1], dz = fl.pos[2] - p[2], dist = Math.hypot(dx, dy, dz);
    const c = (n[0] * dx + n[1] * dy + n[2] * dz) / dist;
    if (c <= 0) return;
    const sh = hit(p[0], p[1], p[2], dx / dist, dy / dist, dz / dist);
    if (sh && sh.distance < dist - 0.02) return;
    const a = (k * c) / Math.max(Math.pow(dist, fl.decay), 0.01);
    out[0] += flE[0] * a; out[1] += flE[1] * a; out[2] += flE[2] * a;
  }
  // radiance arriving at (o) from direction (dir), into out
  function trace(o, dir, depth, out) {
    const hh = hit(o[0], o[1], o[2], dir[0], dir[1], dir[2]);
    if (!hh || outside(hh.point)) { sky(dir[0], dir[1], dir[2], out); return; }
    const f = hh.faceIndex, m = mats[tm[f]];
    out[0] = m.emit[0]; out[1] = m.emit[1]; out[2] = m.emit[2];
    if (depth >= MAXD || !(m.albedo[0] + m.albedo[1] + m.albedo[2] > 0)) return;
    let n = [fN[f * 3], fN[f * 3 + 1], fN[f * 3 + 2]];
    if (!(n[0] || n[1] || n[2])) return;
    if (n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] > 0) n = [-n[0], -n[1], -n[2]];
    const p = [hh.point.x + n[0] * 2e-3, hh.point.y + n[1] * 2e-3, hh.point.z + n[2] * 2e-3];
    let e0 = 0, e1 = 0, e2 = 0;
    if (sun) {
      const c = n[0] * sunDir.x + n[1] * sunDir.y + n[2] * sunDir.z;
      if (c > 0) {
        const sh = hit(p[0], p[1], p[2], sunDir.x, sunDir.y, sunDir.z);
        if (!sh || outside(sh.point)) { e0 = sunE[0] * c / Math.PI; e1 = sunE[1] * c / Math.PI; e2 = sunE[2] * c / Math.PI; }
      }
    }
    const fe = [0, 0, 0];
    fillAt(p, n, fe, 1);
    e0 += fe[0] / Math.PI; e1 += fe[1] / Math.PI; e2 += fe[2] / Math.PI;
    const nd = [0, 0, 0], li = [0, 0, 0];
    cosDir(n, nd);
    trace(p, nd, depth + 1, li);
    out[0] += m.albedo[0] * (e0 + li[0]); out[1] += m.albedo[1] * (e1 + li[1]); out[2] += m.albedo[2] * (e2 + li[2]);
  }
  for (const [k, j] of jobs) {
    const r = lay.regions[k], row = new Float32Array(r.w * 3), valid = new Uint8Array(r.w);
    for (let i = 0; i < r.w; i++) {
      const tp = texelPoint(k, (i + 0.5) / r.w, (j + 0.5) / r.h, meta.size, W, meta.openings);
      if (!tp) continue;
      valid[i] = 1;
      const o = [tp.p[0] + tp.n[0] * 0.01, tp.p[1] + tp.n[1] * 0.01, tp.p[2] + tp.n[2] * 0.01];
      let s0 = 0, s1 = 0, s2 = 0;
      const dir = [0, 0, 0];
      for (let s = 0; s < S; s++) {
        cosDir(tp.n, dir);
        trace(o, dir, 1, tmpC);
        s0 += tmpC[0]; s1 += tmpC[1]; s2 += tmpC[2];
      }
      if (!Number.isFinite(s0 + s1 + s2)) s0 = s1 = s2 = 0;
      const fe = [0, 0, 0];
      fillAt(o, tp.n, fe, 1 - FILL_KEEP);
      row[i * 3] = (Math.PI * s0) / S + fe[0]; row[i * 3 + 1] = (Math.PI * s1) / S + fe[1]; row[i * 3 + 2] = (Math.PI * s2) / S + fe[2];
    }
    parentPort.postMessage({ k, j, row, valid });
  }
  parentPort.postMessage({ end: true });
}
