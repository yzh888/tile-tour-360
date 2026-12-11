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
  strip: new THREE.MeshBasicMaterial({ color: 0xffe2b8 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9 }),
};
export const lacquer = (hex, rough = 0.38) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, clearcoat: 0.3, clearcoatRoughness: 0.3 });
export const fabric = (hex, { map = null, bump = fabricBump, bumpScale = 0.6, sheen = 0.6 } = {}) => {
  const c = new THREE.Color(hex);
  return new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : hex, map, roughness: 0.95, bumpMap: bump, bumpScale,
    sheen, sheenRoughness: 0.65, sheenColor: c.clone().lerp(new THREE.Color(0xffffff), 0.45),
  });
};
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
// Prints in the muted, organic style of today's show flats: arches, soft hills, a brush stroke, a sun
function paperGrain(ctx, W, H, amt = 10, seed = 5) {
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  let s = seed;
  for (let i = 0; i < d.length; i += 4) {
    s = (s * 16807) % 2147483647;
    const n = ((s / 2147483647) - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}
function printCanvas(w, h, seed) {
  const W = 768, H = Math.round((768 * h) / w);
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  const design = seed % 5;
  if (design === 0) { // layered arches, terracotta and sand
    c.fillStyle = "#efe7dc"; c.fillRect(0, 0, W, H);
    const arch = (cx, bw, top, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(cx - bw / 2, H * 0.86); c.lineTo(cx - bw / 2, top + bw / 2); c.arc(cx, top + bw / 2, bw / 2, Math.PI, 0); c.lineTo(cx + bw / 2, H * 0.86); c.fill(); };
    arch(W * 0.42, W * 0.34, H * 0.2, "#c98b6b");
    arch(W * 0.58, W * 0.3, H * 0.36, "#d9c2a5");
    c.fillStyle = "#3b3632"; c.beginPath(); c.arc(W * 0.7, H * 0.22, W * 0.05, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#8f9a86"; c.fillRect(W * 0.2, H * 0.86, W * 0.6, H * 0.012);
  } else if (design === 1) { // calm hills at dusk
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#e9e1d6"); g.addColorStop(1, "#d7cbbb");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = "#e2a77f"; c.beginPath(); c.arc(W * 0.66, H * 0.38, W * 0.09, 0, Math.PI * 2); c.fill();
    [["#a7a99a", 0.55, 0.06], ["#7f8a7c", 0.66, 0.08], ["#56614f", 0.78, 0.05]].forEach(([col, y0, a], k) => {
      c.fillStyle = col; c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) c.lineTo(x, H * (y0 + a * Math.sin(x / W * Math.PI * (1.3 + k * 0.4) + k * 1.7)));
      c.lineTo(W, H); c.fill();
    });
  } else if (design === 2) { // one confident brush stroke and an ochre dot
    c.fillStyle = "#f3efe8"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "#232120"; c.lineCap = "round";
    for (let k = 0; k < 26; k++) {
      c.globalAlpha = 0.18 + 0.03 * (k % 5); c.lineWidth = W * (0.012 + 0.004 * (k % 4));
      const o = (k - 13) * W * 0.0035;
      c.beginPath(); c.moveTo(W * 0.18 + o, H * 0.72 + o); c.bezierCurveTo(W * 0.3, H * 0.15 + o, W * 0.72, H * 0.2 - o, W * 0.8 + o, H * 0.62);
      c.stroke();
    }
    c.globalAlpha = 1; c.fillStyle = "#c79a45"; c.beginPath(); c.arc(W * 0.62, H * 0.55, W * 0.06, 0, Math.PI * 2); c.fill();
  } else if (design === 3) { // soft colour fields
    c.fillStyle = "#ece6dd"; c.fillRect(0, 0, W, H);
    const blob = (x, y, r, col) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(0.7, col); g.addColorStop(1, "rgba(236,230,221,0)"); c.fillStyle = g; c.fillRect(0, 0, W, H); };
    blob(W * 0.35, H * 0.4, W * 0.32, "rgba(166,124,101,0.85)");
    blob(W * 0.62, H * 0.62, W * 0.3, "rgba(120,133,122,0.8)");
    blob(W * 0.5, H * 0.28, W * 0.16, "rgba(213,182,140,0.9)");
  } else { // botanical line drawing
    c.fillStyle = "#f4f1ea"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "#2e3430"; c.lineWidth = W * 0.006; c.lineCap = "round";
    c.beginPath(); c.moveTo(W * 0.5, H * 0.9); c.bezierCurveTo(W * 0.48, H * 0.6, W * 0.55, H * 0.4, W * 0.5, H * 0.12); c.stroke();
    for (let k = 0; k < 7; k++) {
      const y = H * (0.8 - k * 0.1), sd = k % 2 ? 1 : -1, x = W * 0.5 + (k % 3) * 2;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + sd * W * 0.22, y - H * 0.08, x + sd * W * 0.26, y - H * 0.02);
      c.quadraticCurveTo(x + sd * W * 0.12, y + H * 0.02, x, y); c.stroke();
    }
  }
  c.globalAlpha = 1;
  paperGrain(c, W, H, 9, seed * 7 + 3);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const frameOak = () => wood(0xd8c3a5, 0.3);
export function art(w = 0.9, h = 0.6, seed = 3, { frame = "black", mount = 0.07 } = {}) {
  const g = new THREE.Group(), fw = 0.022, fd = 0.035;
  const fm = frame === "oak" ? frameOak() : M.frame;
  // frame: four rails around the mount
  for (const [x, y, ww, hh] of [[0, h / 2 + fw / 2, w + 2 * fw, fw], [0, -h / 2 - fw / 2, w + 2 * fw, fw], [-w / 2 - fw / 2, 0, fw, h], [w / 2 + fw / 2, 0, fw, h]])
    g.add(mesh(rbox(ww, hh, fd, 0.003, 2), fm, x, y, fd / 2));
  g.add(mesh(new THREE.BoxGeometry(w, h, 0.006), new THREE.MeshStandardMaterial({ color: 0xf6f4ef, roughness: 0.9 }), 0, 0, 0.003)); // mount board
  const pw = w - 2 * mount, ph = h - 2 * mount;
  const print = mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshPhysicalMaterial({ map: printCanvas(pw, ph, seed), roughness: 0.8, clearcoat: 0.35, clearcoatRoughness: 0.08 }), 0, 0, 0.0065);
  print.castShadow = false;
  g.add(print);
  return g;
}
// ripple-fold fabric hanging from y = h: folds every `pitch`, a little deeper and looser towards the hem
function drapeGeo(w, h, pitch, depth, seed = 1) {
  const nx = Math.max(24, Math.round((w / pitch) * 10)), geo = new THREE.PlaneGeometry(w, h, nx, 24);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), down = 0.5 - y / h; // 0 at the top, 1 at the hem
    const ph = (x / pitch) * Math.PI * 2 + Math.sin(down * 3 + seed) * 0.35;
    p.setZ(i, depth * (0.85 + 0.3 * down) * Math.sin(ph) + 0.01 * Math.sin(x * 23 + seed) * down);
    p.setY(i, y - 0.004 * Math.abs(Math.sin(ph)) * down);
  }
  geo.translate(0, h / 2, 0);
  geo.computeVertexNormals();
  return geo;
}
let linenTex = null;
function linen() {
  if (!linenTex) { linenTex = repTex(noiseCanvas(256, 70, 128, 2.4, 11), 10); }
  return linenTex;
}
export function curtain(w = 1.2, h = 2.6, hex = 0xd9cfc0, { sheer = true } = {}) {
  const g = new THREE.Group();
  const heavy = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.92, side: THREE.DoubleSide, bumpMap: linen(), bumpScale: 0.5, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.5) });
  const hm = mesh(drapeGeo(w, h - 0.04, 0.12, 0.05, 2), heavy, 0, 0, 0.12);
  g.add(hm);
  if (sheer) {
    const sm = new THREE.MeshPhysicalMaterial({ color: 0xfbfaf6, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.42, depthWrite: false, sheen: 0.5, sheenColor: new THREE.Color(0xffffff) });
    const s = mesh(drapeGeo(w * 1.15, h - 0.05, 0.08, 0.025, 5), sm, 0, 0, 0.05);
    s.castShadow = false;
    g.add(s);
  }
  // slim ceiling track
  g.add(mesh(rbox(w + 0.1, 0.02, 0.1, 0.004, 2), M.white, 0, h - 0.01, 0.085));
  return g;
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
// A wool rug: a pattern painted on a canvas (about 4 mm a pixel) over a pile of noise; styles "border",
// "stripe", "abstract" or "plain"
const rugPile = repTex(noiseCanvas(512, 90, 128, 1, 17), 8);
function rugCanvas(w, d, hex, style) {
  const W = 1024, H = Math.max(64, Math.round((1024 * d) / w)), cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d"), base = new THREE.Color(hex);
  const tone = (k) => "#" + base.clone().multiplyScalar(k).getHexString();
  c.fillStyle = tone(1); c.fillRect(0, 0, W, H);
  if (style === "border") {
    const m = Math.min(W, H) * 0.07;
    c.strokeStyle = tone(0.62); c.lineWidth = Math.min(W, H) * 0.018; c.strokeRect(m, m, W - 2 * m, H - 2 * m);
    c.strokeStyle = tone(0.8); c.lineWidth = Math.min(W, H) * 0.006; c.strokeRect(m * 1.6, m * 1.6, W - 3.2 * m, H - 3.2 * m);
  } else if (style === "stripe") {
    for (let k = 0; k < 9; k++) { c.fillStyle = k % 2 ? tone(0.86) : tone(0.7); c.fillRect(W * (0.06 + k * 0.012) , 0, W * 0.006, H); c.fillRect(W * (0.886 + k * 0.006), 0, W * 0.003, H); }
  } else if (style === "abstract") {
    const blob = (x, y, rx, ry, col, rot) => { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.restore(); };
    blob(W * 0.28, H * 0.62, W * 0.22, H * 0.3, tone(0.82), 0.4);
    blob(W * 0.7, H * 0.35, W * 0.2, H * 0.26, tone(1.08), -0.3);
    blob(W * 0.62, H * 0.75, W * 0.1, H * 0.12, tone(0.66), 0.2);
  }
  // wool: fine fibre speckle
  const img = c.getImageData(0, 0, W, H), dd = img.data;
  let s = 99;
  for (let i = 0; i < dd.length; i += 4) { s = (s * 16807) % 2147483647; const n = ((s / 2147483647) - 0.5) * 16; dd[i] += n; dd[i + 1] += n; dd[i + 2] += n; }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export function rug(w = 2.4, d = 1.7, hex = 0xb9ad9c, style = "border") {
  const mat = new THREE.MeshPhysicalMaterial({ map: rugCanvas(w, d, hex, style), roughness: 1, bumpMap: rugPile, bumpScale: 1.4, sheen: 0.5, sheenRoughness: 0.9, sheenColor: new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.3) });
  const m = mesh(rbox(w, 0.014, d, 0.006, 2), mat, 0, 0.007, d / 2);
  return group(m);
}

// ------------------------------------------------------------------ soft furnishing
// a plump cushion: two quilted faces sewn at the edge; origin at the bottom centre of the edge, upright
function pillowGeo(w, h, t, seg = 22) {
  const pos = [], uv = [], idx = [], row = seg + 1;
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
      const u = -1 + (2 * i) / seg, v = -1 + (2 * j) / seg;
      const puff = Math.pow(Math.max(0, (1 - u * u) * (1 - v * v)), 0.42);
      pos.push(u * (w / 2) * (1 - 0.07 * v * v), v * (h / 2) * (1 - 0.07 * u * u), side * (t / 2) * puff);
      uv.push(i / seg, j / seg);
    }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = base + j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (side > 0) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.translate(0, h / 2, 0);
  return g;
}
function patternTex(hex, kind, rx = 1, ry = 1) {
  const W = 256, cv = document.createElement("canvas");
  cv.width = cv.height = W;
  const c = cv.getContext("2d"), col = new THREE.Color(hex), tone = (k) => "#" + col.clone().multiplyScalar(k).getHexString();
  c.fillStyle = tone(1); c.fillRect(0, 0, W, W);
  if (kind === "stripe") { c.fillStyle = "#efe9df"; for (let x = 0; x < W; x += 32) c.fillRect(x, 0, 10, W); }
  else if (kind === "check") { c.fillStyle = tone(0.8); for (let x = 0; x < W; x += 64) { c.fillRect(x, 0, 18, W); c.fillRect(0, x, W, 18); } }
  else if (kind === "boucle") {
    let s = 7;
    for (let k = 0; k < 2600; k++) { s = (s * 16807) % 2147483647; const x = (s % W); s = (s * 16807) % 2147483647; const y = (s % W); c.fillStyle = k % 2 ? tone(1.12) : tone(0.86); c.beginPath(); c.arc(x, y, 2.2, 0, Math.PI * 2); c.fill(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  return t;
}
export function cushion(w = 0.48, h = 0.48, hex = 0xb27a5c, kind = "plain", t = 0.17) {
  const mat = kind === "plain" ? fabric(hex) : fabric(hex, { map: patternTex(hex, kind) });
  return group(mesh(pillowGeo(w, h, t), mat));
}
// cushions and a draped throw for sofa(w): same origin as the sofa
export function sofaDressing(w = 2.5, { colors = [0xb0745a, 0xd8cdbd, 0x6f7b6a], throwHex = 0x9c5f43 } = {}) {
  const g = new THREE.Group(), arm = 0.2;
  const put = (x, hex, kind, size, lean, yaw) => {
    const c = cushion(size, size, hex, kind);
    c.position.set(x, 0.53, 0.3);
    c.rotation.set(-lean, yaw, 0, "YXZ");
    g.add(c);
  };
  // left end: a big plain and a patterned one in front of it
  put(-w / 2 + arm + 0.3, colors[1], "boucle", 0.55, 0.32, 0.18);
  put(-w / 2 + arm + 0.48, colors[0], "plain", 0.45, 0.22, 0.05);
  // right end
  put(w / 2 - arm - 0.3, colors[2], "plain", 0.52, 0.3, -0.2);
  put(w / 2 - arm - 0.5, colors[1], "stripe", 0.42, 0.2, -0.05);
  // a knitted throw over the right seat, falling over the front edge
  const tw = 0.6, path = [[0.42, 0.57], [0.78, 0.565], [0.86, 0.53], [0.9, 0.42], [0.91, 0.24]];
  const curve = new THREE.CatmullRomCurve3(path.map(([z, y]) => new THREE.Vector3(0, y, z)));
  const seg = 40, nx = 18, pos = [], idx = [];
  for (let j = 0; j <= seg; j++) {
    const p = curve.getPoint(j / seg);
    for (let i = 0; i <= nx; i++) {
      const x = -tw / 2 + (tw * i) / nx;
      const wob = 0.012 * Math.sin(x * 29 + j * 0.6) * (j / seg);
      pos.push(x, p.y + wob, p.z + Math.abs(wob));
    }
  }
  for (let j = 0; j < seg; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  tg.setIndex(idx); tg.computeVertexNormals();
  const knit = repTex(noiseCanvas(128, 110, 128, 3.2, 23), 3);
  const th = mesh(tg, fabric(throwHex, { bump: knit, bumpScale: 2.2, sheen: 0.4 }), w / 2 - arm - 0.45, 0, 0);
  th.material.side = THREE.DoubleSide;
  g.add(th);
  return g;
}
// coffee-table books: a slightly uneven stack
export function bookStack(n = 3, seed = 1) {
  const g = new THREE.Group(), covers = [0x2f3b44, 0xc9b79c, 0x8c4f3a, 0xe9e4da, 0x55604f, 0x1f1f21];
  const pages = new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.9 });
  let y = 0;
  for (let k = 0; k < n; k++) {
    const w = 0.32 - k * 0.025 + ((seed * 7 + k) % 3) * 0.008, d = 0.25 - k * 0.018, t = 0.028 + ((seed + k) % 3) * 0.008;
    const b = new THREE.Group(), cover = new THREE.MeshStandardMaterial({ color: covers[(seed * 3 + k) % covers.length], roughness: 0.55 });
    b.add(mesh(rbox(w, 0.004, d, 0.0015, 1), cover, 0, 0.002, 0));
    b.add(mesh(rbox(w, 0.004, d, 0.0015, 1), cover, 0, t - 0.002, 0));
    b.add(mesh(new THREE.BoxGeometry(0.004, t, d), cover, -w / 2 + 0.002, t / 2, 0));
    b.add(mesh(new THREE.BoxGeometry(w - 0.012, t - 0.006, d - 0.01), pages, 0.004, t / 2, 0));
    b.position.y = y;
    b.rotation.y = (((seed * 5 + k * 3) % 7) - 3) * 0.06;
    g.add(b);
    y += t;
  }
  return g;
}
// a linen drum floor lamp on a slim brass stem
export function floorLamp(h = 1.6) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.03, 40), M.blackMetal, 0, 0.015, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, h - 0.25, 12), M.brass, 0, (h - 0.25) / 2 + 0.03, 0));
  const shade = mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.32, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0xf1e9dc, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffd49a, emissiveIntensity: 0.35, bumpMap: linen(), bumpScale: 0.4 }), 0, h - 0.12, 0);
  shade.castShadow = false;
  g.add(shade);
  const bulb = mesh(new THREE.SphereGeometry(0.04, 16, 12), M.light, 0, h - 0.17, 0);
  bulb.castShadow = false;
  g.add(bulb);
  return g; // origin on the floor at the stem
}
// a tall matte planter with soil, for the trees that come without a pot
export function planter(r = 0.24, h = 0.44, hex = 0xd8d2c6) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.6, bumpMap: plasterBump, bumpScale: 0.15 });
  g.add(mesh(lathe([[0, 0], [r * 0.78, 0], [r * 0.86, 0.02], [r, h * 0.55], [r * 0.98, h], [r * 0.9, h], [r * 0.88, h * 0.6], [0, h * 0.6]], 56), mat));
  g.add(mesh(new THREE.CircleGeometry(r * 0.9, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a2e25, roughness: 1, bumpMap: fabricBump, bumpScale: 2 }), 0, h - 0.04, 0));
  return g;
}
// an upholstered bench for the foot of a bed
export function bench(w = 1.3, hex = 0xb9a48a) {
  const g = new THREE.Group(), d = 0.42;
  g.add(mesh(rbox(w, 0.14, d, 0.045, 4), fabric(hex, { map: patternTex(hex, "boucle", 3, 1) }), 0, 0.4, d / 2));
  for (const sx of [-1, 1]) for (const sz of [0.06, d - 0.06]) g.add(mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.33, 12), M.brass, sx * (w / 2 - 0.07), 0.165, sz));
  return g;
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
  const thr = fabric(throwHex, { map: patternTex(throwHex, "check", 5, 1.3) }), tz = 0.1 + l * 0.82;
  g.add(mesh(rbox(w + 0.1, 0.025, 0.5, 0.012, 2), thr, 0, 0.61, tz)); // throw across the foot, over both sides
  for (const sx of [-1, 1]) g.add(mesh(rbox(0.02, 0.26, 0.5, 0.01, 2), thr, sx * (w / 2 + 0.05), 0.49, tz));
  // euro shams against the headboard, sleeping pillows in front, a lumbar cushion
  for (const x of [-w / 4, w / 4]) {
    const s = cushion(w / 2 - 0.06, 0.62, 0xd3c4ae, "plain", 0.2);
    s.position.set(x, 0.56, 0.2); s.rotation.x = -0.28;
    g.add(s);
    const p = cushion(w / 2 - 0.14, 0.46, 0xfaf8f4, "plain", 0.16);
    p.position.set(x, 0.58, 0.42); p.rotation.x = -1.05;
    g.add(p);
  }
  const lum = cushion(w / 2.4, 0.3, throwHex, "stripe", 0.13);
  lum.position.set(0, 0.6, 0.58); lum.rotation.x = -0.5;
  g.add(lum);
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
