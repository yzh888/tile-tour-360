// Procedural furniture and fittings at real size (metres). Each builder returns a Group whose origin is on
// the floor at the back-centre of the piece (the side that goes against the wall), front facing +z.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// ------------------------------------------------------------------ materials
const texLoader = new THREE.TextureLoader();
function noiseCanvas(size, amp, base, scale = 1, seed = 1) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(size, size), d = img.data;
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = (i / size) | 0;
    const weave = scale > 1 ? (Math.sin(x * scale) * Math.sin(y * scale)) * 0.5 : 0;
    const v = base + (r() - 0.5 + weave * 0.6) * amp;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
function repTex(cv, rep = 1, srgb = false) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const fabricBump = repTex(noiseCanvas(256, 60, 128, 1.6, 7), 6);
const plasterBump = repTex(noiseCanvas(512, 26, 128, 1, 3), 3);

let oakTex = null;
function oak(rep = 1) {
  if (!oakTex) { oakTex = texLoader.load("materials/oak.jpg"); oakTex.colorSpace = THREE.SRGBColorSpace; oakTex.wrapS = oakTex.wrapT = THREE.RepeatWrapping; oakTex.anisotropy = 8; }
  const t = oakTex.clone(); t.repeat.set(rep, rep); t.needsUpdate = true;
  return t;
}
let stoneTex = null;
function quartz() {
  if (!stoneTex) { stoneTex = texLoader.load("materials/calacatta.jpg"); stoneTex.colorSpace = THREE.SRGBColorSpace; stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping; stoneTex.anisotropy = 8; }
  return stoneTex;
}

export const M = {
  ceramic: new THREE.MeshPhysicalMaterial({ color: 0xf6f6f3, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 }),
  chrome: new THREE.MeshPhysicalMaterial({ color: 0xf0f0f0, metalness: 1, roughness: 0.07 }),
  steel: new THREE.MeshPhysicalMaterial({ color: 0xc8c8c6, metalness: 1, roughness: 0.32 }),
  blackMetal: new THREE.MeshPhysicalMaterial({ color: 0x1b1b1c, metalness: 0.8, roughness: 0.4 }),
  brass: new THREE.MeshPhysicalMaterial({ color: 0xd7b278, metalness: 1, roughness: 0.25 }),
  blackGlass: new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xeef6f4, roughness: 0.02, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
  windowGlass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, transparent: true, opacity: 0.06, depthWrite: false }),
  paint: new THREE.MeshStandardMaterial({ color: 0xebe7e0, roughness: 0.92, bumpMap: plasterBump, bumpScale: 0.25 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.95 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf1efea, roughness: 0.55 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.45, metalness: 0.4 }),
  door: new THREE.MeshStandardMaterial({ color: 0xece9e3, roughness: 0.4 }),
  screen: new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.08, clearcoat: 1 }),
  light: new THREE.MeshBasicMaterial({ color: 0xfff3dc }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 }),
};
export const lacquer = (hex, rough = 0.38) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, clearcoat: 0.3, clearcoatRoughness: 0.3 });
export const fabric = (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.96, bumpMap: fabricBump, bumpScale: 0.6 });
export const wood = (tint = 0xffffff, rep = 1) => new THREE.MeshStandardMaterial({ color: tint, map: oak(rep), roughness: 0.55 });
export function stoneTop() {
  return new THREE.MeshPhysicalMaterial({ map: quartz(), roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.05 });
}

// ------------------------------------------------------------------ helpers
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const rbox = (w, h, d, r = 0.01, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
// box placed by its min corner (x0, y0, z0)
function boxAt(g, mat, x0, y0, z0, w, h, d, r = 0.003) {
  const m = mesh(rbox(w, h, d, r, 2), mat, x0 + w / 2, y0 + h / 2, z0 + d / 2);
  g.add(m);
  return m;
}
function group(...kids) { const g = new THREE.Group(); kids.forEach((k) => g.add(k)); return g; }
function lathe(points, segs = 48) { return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs); }

// a tap: vertical body and a curved spout, chrome
function tap(height = 0.28, reach = 0.16, mat = M.chrome) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.04, 24), mat, 0, 0.02, 0));
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.04, 0), new THREE.Vector3(0, height, 0), new THREE.Vector3(0, height + 0.02, reach * 0.6), new THREE.Vector3(0, height - 0.04, reach));
  g.add(mesh(new THREE.TubeGeometry(curve, 32, 0.011, 16), mat));
  g.add(mesh(new THREE.CylinderGeometry(0.004, 0.018, 0.09, 12), mat, 0.03, height * 0.45, -0.005).rotateZ(-1.2));
  return g;
}

// ------------------------------------------------------------------ living
export function tv(w = 1.45) {
  const h = w * 0.5625, g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w, h, 0.025), M.blackMetal, 0, 0, 0.03));
  const s = mesh(new THREE.PlaneGeometry(w - 0.012, h - 0.012), M.screen, 0, 0, 0.0431);
  g.add(s);
  return g; // origin at the centre of the screen, back on the wall
}
export function art(w = 0.9, h = 0.6, seed = 3) {
  const cv = document.createElement("canvas");
  cv.width = 512; cv.height = Math.round(512 * h / w);
  const ctx = cv.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, cv.width, cv.height);
  const pal = [["#d8cdbb", "#b89a7a", "#33393d"], ["#c9d2cf", "#8aa39b", "#2f3a36"], ["#e6ddd0", "#c08a6a", "#4a3b35"]][seed % 3];
  grad.addColorStop(0, pal[0]); grad.addColorStop(1, pal[1]);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.globalAlpha = 0.85; ctx.fillStyle = pal[2];
  ctx.beginPath(); ctx.arc(cv.width * 0.62, cv.height * 0.45, cv.height * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.5; ctx.fillStyle = pal[0];
  ctx.fillRect(cv.width * 0.18, cv.height * 0.62, cv.width * 0.5, cv.height * 0.06);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.03), M.frame, 0, 0, 0.015));
  g.add(mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }), 0, 0, 0.031));
  return g;
}
export function curtain(w = 1.2, h = 2.6, hex = 0xe7e0d4) {
  const geo = new THREE.PlaneGeometry(w, h, 64, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.045 * Math.sin((p.getX(i) / w) * Math.PI * 2 * (w / 0.16)));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95, side: THREE.DoubleSide, transparent: true, opacity: 0.93 });
  const m = mesh(geo, mat, 0, h / 2, 0.08);
  m.castShadow = false; // sheer: let the sun through
  return group(m);
}
export function sofa(w = 2.5, hex = 0xb9b2a6) {
  const g = new THREE.Group(), f = fabric(hex), d = 0.95;
  g.add(mesh(rbox(w, 0.1, d - 0.05, 0.02, 2), M.rubber, 0, 0.06, d / 2)); // shadow gap plinth
  g.add(mesh(rbox(w, 0.3, d, 0.05, 4), f, 0, 0.25, d / 2)); // base
  const arm = 0.2, n = 3, sw = (w - 2 * arm) / n;
  for (const sx of [-1, 1]) g.add(mesh(rbox(arm, 0.58, d, 0.07, 4), f, sx * (w / 2 - arm / 2), 0.39, d / 2));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + arm + sw * (i + 0.5);
    g.add(mesh(rbox(sw - 0.01, 0.16, d - 0.25, 0.06, 4), f, x, 0.47, d / 2 + 0.1)); // seat cushion
    const back = mesh(rbox(sw - 0.02, 0.48, 0.2, 0.08, 4), f, x, 0.66, 0.2);
    back.rotation.x = -0.12;
    g.add(back);
  }
  g.add(mesh(rbox(w, 0.44, 0.16, 0.05, 4), f, 0, 0.52, 0.08)); // frame back
  return g;
}
export function rug(w = 2.4, d = 1.7, hex = 0xb9ad9c) {
  const m = mesh(rbox(w, 0.012, d, 0.005, 1), new THREE.MeshStandardMaterial({ color: hex, roughness: 1, bumpMap: fabricBump, bumpScale: 1 }), 0, 0.006, d / 2);
  return group(m);
}

// ------------------------------------------------------------------ bedroom
export function bed(w = 1.8, l = 2.1, { frame = 0x8c8173, linen = 0xf2efe9, throwHex = 0x9a8a74 } = {}) {
  const g = new THREE.Group(), fr = fabric(frame);
  g.add(mesh(rbox(w + 0.16, 1.15, 0.1, 0.04, 4), fr, 0, 0.575, 0.05)); // headboard
  g.add(mesh(rbox(w + 0.06, 0.32, l, 0.03, 3), fr, 0, 0.18, 0.1 + l / 2)); // base
  g.add(mesh(rbox(w - 0.02, 0.24, l - 0.06, 0.06, 4), fabric(linen), 0, 0.45, 0.12 + l / 2)); // mattress + duvet
  // duvet: draped over the mattress and hanging down the sides and foot
  g.add(mesh(rbox(w + 0.04, 0.05, l * 0.7, 0.025, 3), fabric(linen), 0, 0.575, 0.12 + l * 0.65 - 0.02));
  for (const sx of [-1, 1]) g.add(mesh(rbox(0.025, 0.2, l * 0.7, 0.012, 2), fabric(linen), sx * (w / 2 + 0.008), 0.49, 0.12 + l * 0.65 - 0.02));
  g.add(mesh(rbox(w + 0.04, 0.22, 0.025, 0.012, 2), fabric(linen), 0, 0.49, 0.1 + l - 0.005));
  g.add(mesh(rbox(w + 0.06, 0.025, 0.5, 0.012, 2), fabric(throwHex), 0, 0.61, 0.1 + l * 0.82)); // throw
  for (const x of [-w / 4, w / 4]) g.add(mesh(rbox(w / 2 - 0.08, 0.16, 0.42, 0.07, 4), fabric(0xfaf8f4), x, 0.64, 0.38));
  g.add(mesh(rbox(w / 2.4, 0.13, 0.14, 0.06, 4), fabric(throwHex), 0, 0.62, 0.66));
  return g;
}
export function lampTable() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.32, 32), M.ceramic, 0, 0.16, 0));
  const shade = mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.22, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0xf3ece0, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffd9a0, emissiveIntensity: 0.25 }), 0, 0.43, 0);
  shade.castShadow = false;
  g.add(shade);
  return g;
}

// ------------------------------------------------------------------ kitchen
// A run of base cabinets with a stone top; options mark a sink and a hob position (metres from the left end)
export function kitchenBase(len, { sink = null, hob = null, door = 0xe9e6df, depth = 0.6 } = {}) {
  const g = new THREE.Group(), H = 0.86, top = 0.03, plinth = 0.1;
  const body = lacquer(door, 0.32);
  boxAt(g, M.rubber, -len / 2, 0, 0.05, len, plinth, depth - 0.1); // recessed plinth
  // doors of about 60 cm with 3 mm gaps
  const n = Math.max(1, Math.round(len / 0.6)), dw = len / n;
  for (let i = 0; i < n; i++) {
    const x0 = -len / 2 + i * dw;
    boxAt(g, body, x0 + 0.0015, plinth, depth - 0.56, dw - 0.003, H - plinth - top - 0.003, 0.56, 0.002);
    boxAt(g, M.steel, x0 + dw / 2 - 0.15, H - top - 0.06, depth + 0.0, 0.3, 0.012, 0.02, 0.004); // bar handle
  }
  // stone top with cut-outs
  const shape = new THREE.Shape();
  shape.moveTo(-len / 2, 0); shape.lineTo(len / 2, 0); shape.lineTo(len / 2, depth + 0.02); shape.lineTo(-len / 2, depth + 0.02); shape.closePath();
  if (sink != null) {
    const h = new THREE.Path(), x = -len / 2 + sink;
    h.moveTo(x - 0.36, 0.12); h.lineTo(x + 0.36, 0.12); h.lineTo(x + 0.36, 0.52); h.lineTo(x - 0.36, 0.52); h.closePath();
    shape.holes.push(h);
  }
  const topGeo = new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 });
  topGeo.rotateX(Math.PI / 2); // shape y -> world z
  // uvs of an extruded cap are in metres; the stone texture covers ~2.4 m
  const uv = topGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.4, uv.getY(i) / 2.4);
  g.add(mesh(topGeo, stoneTop(), 0, H, 0));
  if (sink != null) {
    const x = -len / 2 + sink, sg = new THREE.Group();
    const bw = 0.72, bd = 0.4, bh = 0.2, t = 0.002;
    for (const [w, h, d, px, py, pz] of [[bw, t, bd, 0, -bh, 0], [bw, bh, t, 0, -bh / 2, -bd / 2], [bw, bh, t, 0, -bh / 2, bd / 2], [t, bh, bd, -bw / 2, -bh / 2, 0], [t, bh, bd, bw / 2, -bh / 2, 0]])
      sg.add(mesh(new THREE.BoxGeometry(w, h, d), M.steel, px, py, pz));
    sg.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 24), M.chrome, 0, -bh + 0.003, 0));
    sg.position.set(x, H - 0.002, 0.32);
    g.add(sg);
    const tp = tap(0.32, 0.2, M.chrome);
    tp.position.set(x, H, 0.07);
    g.add(tp);
  }
  if (hob != null) {
    const x = -len / 2 + hob;
    const hb = mesh(rbox(0.6, 0.006, 0.5, 0.003, 2), M.blackGlass, x, H + 0.003, 0.3);
    g.add(hb);
    const ring = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.3 });
    for (const [dx, dz, r] of [[-0.15, -0.1, 0.09], [0.15, -0.1, 0.07], [-0.15, 0.12, 0.07], [0.15, 0.12, 0.09]]) {
      const rg = mesh(new THREE.RingGeometry(r - 0.004, r, 48), ring, x + dx, H + 0.0065, 0.3 + dz);
      rg.rotation.x = -Math.PI / 2; rg.castShadow = false;
      g.add(rg);
    }
  }
  return g;
}
export function kitchenWall(len, { door = 0xe9e6df, h = 0.72, depth = 0.35 } = {}) {
  const g = new THREE.Group(), body = lacquer(door, 0.32);
  const n = Math.max(1, Math.round(len / 0.6)), dw = len / n;
  for (let i = 0; i < n; i++) {
    const x0 = -len / 2 + i * dw;
    boxAt(g, body, x0 + 0.0015, 0, 0, dw - 0.003, h, depth, 0.002);
    boxAt(g, M.steel, x0 + dw / 2 - 0.1, 0.03, depth, 0.2, 0.01, 0.018, 0.004);
  }
  return g; // origin at the bottom of the cabinets; raise it to ~1.45 m
}
export function hood(w = 0.9) {
  const g = new THREE.Group();
  boxAt(g, M.steel, -w / 2, 0, 0, w, 0.06, 0.5, 0.004);
  boxAt(g, M.steel, -0.13, 0.06, 0.04, 0.26, 0.9, 0.26, 0.004);
  return g;
}
export function fridge(w = 0.75, h = 1.95) {
  const g = new THREE.Group();
  boxAt(g, M.steel, -w / 2, 0, 0, w, h, 0.68, 0.01);
  boxAt(g, M.steel, -w / 2 + 0.005, h * 0.62, 0.68, w - 0.01, 0.004, 0.004);
  for (const [y, l] of [[h * 0.66, 0.4], [h * 0.3, 0.5]]) boxAt(g, M.chrome, w / 2 - 0.08, y, 0.69, 0.02, l, 0.03, 0.006);
  return g;
}
export function island(w = 2.0, d = 0.9, door = 0x3d4a45) {
  const g = new THREE.Group(), body = lacquer(door, 0.35);
  boxAt(g, body, -w / 2 + 0.25, 0.1, -d / 2, w - 0.25, 0.73, d - 0.05, 0.003);
  boxAt(g, M.rubber, -w / 2 + 0.3, 0, -d / 2 + 0.05, w - 0.35, 0.1, d - 0.15);
  const top = mesh(rbox(w, 0.04, d + 0.05, 0.004, 2), stoneTop(), 0, 0.88, 0.0);
  const uv = top.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2.4, uv.getY(i) * d / 2.4);
  g.add(top);
  return g; // centred
}
export function pendant(drop = 0.7) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.002, 0.002, drop, 6), M.blackMetal, 0, -drop / 2, 0));
  const shade = mesh(lathe([[0.01, 0], [0.06, -0.02], [0.13, -0.16], [0.135, -0.165]], 40), new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }), 0, -drop, 0);
  g.add(shade);
  const bulb = mesh(new THREE.SphereGeometry(0.035, 16, 12), M.light, 0, -drop - 0.12, 0);
  bulb.castShadow = false;
  g.add(bulb);
  return g; // origin at the ceiling
}
export function diningTable(w = 1.6, d = 0.9) {
  const g = new THREE.Group();
  const top = mesh(rbox(w, 0.03, d, 0.008, 2), stoneTop(), 0, 0.745, 0);
  const uv = top.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2.4, uv.getY(i) * d / 2.4);
  g.add(top);
  for (const sx of [-1, 1]) {
    const leg = mesh(new THREE.BoxGeometry(0.06, 0.73, d * 0.7), M.blackMetal, sx * (w / 2 - 0.2), 0.365, 0);
    g.add(leg);
  }
  return g;
}

// ------------------------------------------------------------------ bathroom
export function vanity(w = 0.9, { door = 0x6f5a46, basins = 1 } = {}) {
  const g = new THREE.Group(), y0 = 0.35, h = 0.48, d = 0.48;
  boxAt(g, wood(door, 1), -w / 2, y0, 0, w, h, d, 0.004);
  const top = mesh(rbox(w + 0.01, 0.02, d + 0.01, 0.003, 2), stoneTop(), 0, y0 + h + 0.01, d / 2);
  g.add(top);
  const xs = basins === 2 ? [-w / 4, w / 4] : [0];
  for (const x of xs) {
    // vessel basin: an oval bowl sitting on the top
    const b = mesh(lathe([[0.0, 0.004], [0.2, 0.004], [0.215, 0.02], [0.23, 0.12], [0.222, 0.125], [0.205, 0.03], [0.0, 0.016]], 64), M.ceramic, x, y0 + h + 0.02, d / 2 + 0.02);
    b.scale.set(1, 1, 0.78);
    g.add(b);
    const tp = tap(0.3, 0.17);
    tp.position.set(x, y0 + h + 0.02, 0.05);
    g.add(tp);
  }
  return g;
}
export function mirrorPanel(w = 0.8, h = 0.9) {
  const g = new THREE.Group();
  g.add(mesh(rbox(w + 0.02, h + 0.02, 0.025, 0.012, 3), M.blackMetal, 0, 0, 0.0125));
  const glow = mesh(new THREE.PlaneGeometry(w + 0.03, 0.01), M.light, 0, -h / 2 - 0.016, 0.02);
  glow.castShadow = false;
  g.add(glow);
  return g; // the reflecting surface is added by the room builder (it needs the renderer)
}
export function toilet() {
  const g = new THREE.Group();
  // wall-hung: a bowl shaped from a lathe, stretched front to back, and a lid
  // egg-shaped body, 36 x 54 cm, hung 22 cm above the floor; rim at 40 cm
  const bowl = mesh(lathe([[0.0, 0.0], [0.09, 0.0], [0.15, 0.03], [0.175, 0.1], [0.182, 0.16], [0.178, 0.175], [0.15, 0.172], [0.07, 0.1], [0.0, 0.09]], 72), M.ceramic, 0, 0.22, 0.28);
  bowl.scale.set(1, 1, 1.5);
  g.add(bowl);
  g.add(mesh(rbox(0.3, 0.17, 0.12, 0.05, 4), M.ceramic, 0, 0.31, 0.06)); // fixing block into the wall
  // thin seat lid
  const lid = mesh(lathe([[0.0, 0.03], [0.14, 0.027], [0.172, 0.016], [0.182, 0.004], [0.18, 0.0], [0.0, 0.0]], 72), M.ceramic, 0, 0.397, 0.285);
  lid.scale.set(1, 1, 1.5);
  g.add(lid);
  // flush plate on the wall
  boxAt(g, M.chrome, -0.12, 0.98, 0, 0.24, 0.16, 0.012, 0.004);
  return g;
}
export function bathtub(l = 1.7, w = 0.8) {
  const g = new THREE.Group();
  const prof = [[0.0, 0.02], [0.3, 0.02], [0.4, 0.08], [0.43, 0.3], [0.445, 0.56], [0.43, 0.58], [0.415, 0.56], [0.4, 0.32], [0.37, 0.12], [0.26, 0.09], [0.0, 0.085]];
  const tub = mesh(lathe(prof, 96), M.ceramic, 0, 0, 0);
  tub.scale.set(l / 0.89, 1, w / 0.89);
  g.add(tub);
  // free-standing floor tap at one end
  const ft = new THREE.Group();
  ft.add(mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.9, 24), M.chrome, 0, 0.45, 0));
  const c = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 0.88, 0), new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0.12, 1.0, 0), new THREE.Vector3(0.2, 0.92, 0));
  ft.add(mesh(new THREE.TubeGeometry(c, 24, 0.012, 12), M.chrome));
  ft.position.set(l / 2 + 0.08, 0, 0);
  ft.rotation.y = Math.PI;
  g.add(ft);
  return g; // centred
}
export function showerScreen(w = 0.9, h = 2.0) {
  const g = new THREE.Group();
  const glass = mesh(new THREE.BoxGeometry(0.008, h, w), M.glass, 0, h / 2 + 0.01, w / 2);
  glass.castShadow = false;
  g.add(glass);
  boxAt(g, M.chrome, -0.01, 0, 0, 0.02, h + 0.01, 0.03, 0.003);
  boxAt(g, M.chrome, -0.006, h + 0.01, 0, 0.012, 0.012, w, 0.003);
  return g; // a panel running from the wall (z = 0) into the room along +z, at x = 0
}
export function showerHead(armLen = 0.4) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.01, 0.01, armLen, 12), M.chrome, 0, 0, armLen / 2).rotateX(Math.PI / 2));
  g.add(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 48), M.chrome, 0, -0.02, armLen));
  // mixer on the wall below
  g.add(mesh(rbox(0.12, 0.2, 0.03, 0.01, 2), M.chrome, 0, -1.0, 0.015));
  g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 20), M.chrome, 0, -0.95, 0.05).rotateX(Math.PI / 2));
  return g; // origin where the arm leaves the wall
}
export function towel(w = 0.5, hex = 0xd8cfc2) {
  const g = new THREE.Group();
  boxAt(g, M.chrome, -w / 2 - 0.03, 0, 0.0, w + 0.06, 0.012, 0.06, 0.005);
  g.add(mesh(rbox(w, 0.5, 0.03, 0.012, 3), fabric(hex), 0, -0.22, 0.07));
  return g;
}
