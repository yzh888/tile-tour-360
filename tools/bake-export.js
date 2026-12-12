// Offline light baking, step 1 (runs in the browser, on the 3D page): dumps the room the viewer has built
// (triangles in world space, each material's average colour, glow and glass flags, the sun, the view out of
// the windows) for tools/bake.mjs. Use: in the page's console
//   const { exportBake } = await import("./tools/bake-export.js"); const blob = await exportBake(tileTour3d.viewer);
import * as THREE from "three";

const avgCache = new WeakMap();
function textureAverage(tex) {
  const img = tex?.image;
  if (!img) return [1, 1, 1];
  if (avgCache.has(img)) return avgCache.get(img);
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const x = c.getContext("2d", { willReadFrequently: true });
  let out = [1, 1, 1];
  try {
    x.drawImage(img, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data, s = [0, 0, 0];
    for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) s[k] += Math.pow(d[i * 4 + k] / 255, 2.2);
    out = s.map((v) => v / 256);
  } catch { /* unreadable texture: treat as white */ }
  avgCache.set(img, out);
  return out;
}

function matInfo(m) {
  const map = m.map ? textureAverage(m.map) : [1, 1, 1];
  const col = m.color ? [m.color.r, m.color.g, m.color.b] : [1, 1, 1];
  let albedo = col.map((v, k) => Math.min(0.92, v * map[k]));
  if (m.metalness > 0.5) albedo = albedo.map((v) => v * 0.35); // metals scatter little diffuse light
  let emit = [0, 0, 0];
  if (m.isMeshBasicMaterial) { emit = col.map((v, k) => v * map[k] * 2.5); albedo = [0, 0, 0]; }
  else if (m.emissive && m.emissiveIntensity > 0) emit = [m.emissive.r, m.emissive.g, m.emissive.b].map((v) => v * m.emissiveIntensity);
  const pass = (m.transparent && m.opacity < 0.5) || m.transmission > 0.3 || !m.visible;
  return { albedo, emit, pass };
}

export async function exportBake(v) {
  const room = v.room, def = v.def, { w, d, h } = v.size;
  room.root.updateMatrixWorld(true);
  const mats = [], matIndex = new Map(), tris = [], tm = [];
  const idx = (m) => {
    if (!matIndex.has(m)) { matIndex.set(m, mats.length); mats.push(matInfo(m)); }
    return matIndex.get(m);
  };
  const a = new THREE.Vector3();
  room.root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.isReflector) return;
    let hidden = false;
    for (let p = o; p; p = p.parent) if (!p.visible) hidden = true;
    if (hidden) return;
    const g = o.geometry, pos = g.attributes.position, index = g.index;
    const ml = Array.isArray(o.material) ? o.material : [o.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];
    for (const gr of groups) {
      const m = ml[gr.materialIndex ?? 0];
      if (!m) continue;
      const mi = idx(m);
      if (mats[mi].pass && !mats[mi].emit.some((x) => x > 0)) continue; // glass lets light through: leave it out
      for (let i = gr.start; i < gr.start + gr.count; i++) {
        a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
        tris.push(a.x, a.y, a.z);
        if (i % 3 === 2) tm.push(mi);
      }
    }
  });
  // the view out of the windows, 64 x 32, linear
  const bg = new Float32Array(64 * 32 * 3);
  const img = v.scene.background?.image;
  if (img) {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 32;
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0, 64, 32);
    const dd = x.getImageData(0, 0, 64, 32).data, k = v.scene.backgroundIntensity ?? 1;
    for (let i = 0; i < 64 * 32; i++) for (let c2 = 0; c2 < 3; c2++) bg[i * 3 + c2] = Math.pow(dd[i * 4 + c2] / 255, 2.2) * k;
  }
  const sunDir = v.sun.position.clone().sub(v.sun.target.position).normalize();
  const openings = {};
  for (const key of ["N", "E", "S", "W"]) {
    const W = room.walls[key];
    openings[key] = (def.openings || []).length ? (await import("../js/three3d/room.js?v=25")).openingsOn({ ...def, size: v.size }, key, W).map((o) => [o.u0, o.u1, o.y0, o.y1]) : [];
  }
  const meta = {
    id: def.id, size: { w, d, h }, tris: tm.length, mats,
    sun: v.sun.visible ? { dir: sunDir.toArray(), intensity: v.sun.intensity, color: [v.sun.color.r, v.sun.color.g, v.sun.color.b] } : null,
    openings,
    fill: { pos: v.fill.position.toArray(), intensity: def.fill ?? 5, decay: v.fill.decay, color: [v.fill.color.r, v.fill.color.g, v.fill.color.b] },
  };
  const head = new TextEncoder().encode(JSON.stringify(meta));
  const pad = (4 - ((head.length + 4) % 4)) % 4;
  const len = new Uint32Array([head.length + pad]);
  const body = [len, head, new Uint8Array(pad).fill(32), new Float32Array(tris), new Uint16Array(tm), bg];
  return new Blob(body);
}
