// Builds a rectangular room from a definition: walls with thickness and openings, floor, ceiling,
// windows, doors, skirting, and the furniture placed against its walls. Units: metres.
// Room space: x 0..w (east), z 0..d (south), y up. Walls N (z = 0), E (x = w), S (z = d), W (x = 0).
import * as THREE from "three";
import { M } from "./fixtures.js?v=24";
import * as FX from "./fixtures.js?v=24";

const T = 0.2; // wall thickness

export function wallsOf(w, d) {
  return {
    N: { s: new THREE.Vector3(0, 0, 0), U: new THREE.Vector3(1, 0, 0), N: new THREE.Vector3(0, 0, 1), L: w },
    E: { s: new THREE.Vector3(w, 0, 0), U: new THREE.Vector3(0, 0, 1), N: new THREE.Vector3(-1, 0, 0), L: d },
    S: { s: new THREE.Vector3(w, 0, d), U: new THREE.Vector3(-1, 0, 0), N: new THREE.Vector3(0, 0, -1), L: w },
    W: { s: new THREE.Vector3(0, 0, d), U: new THREE.Vector3(0, 0, -1), N: new THREE.Vector3(1, 0, 0), L: d },
  };
}
// where along a wall something sits: a (fraction), am (metres from the wall's left end), ae (metres from its right end)
export function along(spec, L) {
  if (spec.am != null) return spec.am;
  if (spec.ae != null) return L - spec.ae;
  return (spec.a ?? 0.5) * L;
}
function frameMatrix(W) {
  const m = new THREE.Matrix4().makeBasis(W.U, new THREE.Vector3(0, 1, 0), W.N);
  m.setPosition(W.s);
  return m;
}
// put an object against a wall: u along it, off from its face, at height y; object front (+z) faces into the room
export function placeOnWall(obj, W, u, off = 0, y = 0, extraYaw = 0) {
  obj.position.copy(W.s).addScaledVector(W.U, u).addScaledVector(W.N, off);
  obj.position.y = y;
  obj.rotation.set(0, Math.atan2(W.N.x, W.N.z) + extraYaw, 0);
  return obj;
}

// ------------------------------------------------------------------ walls
export function openingsOn(def, key, W) {
  return (def.openings || []).filter((o) => o.wall === key).map((o) => {
    const c = along(o, W.L), half = o.w / 2;
    const cc = Math.max(half + 0.08, Math.min(W.L - half - 0.08, c));
    return { ...o, u0: cc - half, u1: cc + half, y0: o.sill ?? 0, y1: Math.min((o.sill ?? 0) + o.h, def.size.h - 0.05) };
  }).sort((a, b) => a.u0 - b.u0);
}

function wallGeometry(L, H, ops) {
  // outline with notches for openings that reach the floor, holes for the rest
  const shape = new THREE.Shape();
  shape.moveTo(-T, 0);
  for (const o of ops.filter((o) => o.y0 <= 0.001)) { shape.lineTo(o.u0, 0); shape.lineTo(o.u0, o.y1); shape.lineTo(o.u1, o.y1); shape.lineTo(o.u1, 0); }
  shape.lineTo(L + T, 0); shape.lineTo(L + T, H); shape.lineTo(-T, H); shape.closePath();
  for (const o of ops.filter((o) => o.y0 > 0.001)) {
    const h = new THREE.Path();
    h.moveTo(o.u0, o.y0); h.lineTo(o.u0, o.y1); h.lineTo(o.u1, o.y1); h.lineTo(o.u1, o.y0); h.closePath();
    shape.holes.push(h);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -T); // z in [-T, 0]: z = 0 is the face inside the room
  // split the lids: inside face -> material 0, outside face -> 1, cut edges (reveals) -> 2
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const caps = geo.groups[0], sides = geo.groups[1];
  const inner = [], outer = [];
  for (let i = caps.start; i < caps.start + caps.count; i += 3) (pos.getZ(i) > -T / 2 ? inner : outer).push(i);
  geo.clearGroups();
  // reorder vertices so groups are contiguous
  const order = [...inner.flatMap((i) => [i, i + 1, i + 2]), ...outer.flatMap((i) => [i, i + 1, i + 2])];
  for (let i = sides.start; i < sides.start + sides.count; i++) order.push(i);
  const g2 = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = geo.attributes[name], out = new Float32Array(order.length * a.itemSize);
    order.forEach((src, k) => { for (let c = 0; c < a.itemSize; c++) out[k * a.itemSize + c] = a.array[src * a.itemSize + c]; });
    g2.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  const ni = inner.length * 3, no = outer.length * 3;
  g2.addGroup(0, ni, 0); g2.addGroup(ni, no, 1); g2.addGroup(ni + no, order.length - ni - no, 2);
  // tile coordinates on the inside face: metres, a joint on the wall's centre line, rows from the floor
  const u2 = g2.attributes.uv, p2 = g2.attributes.position;
  for (let k = 0; k < ni; k++) u2.setXY(k, p2.getX(k) - L / 2, p2.getY(k));
  geo.dispose();
  return g2;
}

// ------------------------------------------------------------------ openings
function windowFrame(o, glassFloor) {
  const g = new THREE.Group(), w = o.u1 - o.u0, h = o.y1 - o.y0, f = 0.055, dz = -T * 0.55;
  const bar = (x, y, bw, bh) => { const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.07), M.frame); m.position.set(x, y, dz); m.castShadow = m.receiveShadow = true; g.add(m); };
  bar(w / 2, f / 2, w, f); bar(w / 2, h - f / 2, w, f); bar(f / 2, h / 2, f, h); bar(w - f / 2, h / 2, f, h);
  const panes = Math.max(1, Math.round(w / (glassFloor ? 1.0 : 0.9)));
  for (let i = 1; i < panes; i++) bar((w * i) / panes, h / 2, f * 0.8, h);
  if (!glassFloor && h > 1.3) bar(w / 2, h * 0.72, w, f * 0.7);
  const gl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.windowGlass);
  gl.position.set(w / 2, h / 2, dz);
  g.add(gl);
  if (o.y0 > 0.01) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.03, T * 0.5 + 0.03), FX.stoneTop());
    sill.position.set(w / 2, -0.015, -T * 0.25 + 0.015);
    sill.castShadow = sill.receiveShadow = true;
    g.add(sill);
  }
  g.position.set(o.u0, o.y0, 0);
  return g;
}
function doorLeaf(o) {
  const g = new THREE.Group(), w = o.u1 - o.u0, h = o.y1;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(w - 0.01, h - 0.005, 0.04), M.door);
  leaf.position.set(w / 2, (h - 0.005) / 2, -0.06);
  leaf.castShadow = leaf.receiveShadow = true;
  g.add(leaf);
  // architrave around the opening on the room side
  const trim = (x, y, bw, bh) => { const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.015), M.white); m.position.set(x, y, 0.0075); m.castShadow = m.receiveShadow = true; g.add(m); };
  trim(-0.035, h / 2, 0.07, h); trim(w + 0.035, h / 2, 0.07, h); trim(w / 2, h + 0.035, w + 0.14, 0.07);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.016, 0.016), M.blackMetal);
  lever.position.set(w - 0.12, 1.0, -0.02);
  g.add(lever);
  g.position.set(o.u0, 0, 0);
  return g;
}

// ------------------------------------------------------------------ build
// ---------------------------------------------------------------- suspended ceiling
// A plasterboard band round the room (the usual Chinese "回字形吊顶") with a hidden LED strip on a
// lip at its inner edge washing the raised centre, and downlights in the band.
const COVE_B = 0.4, COVE_T = 0.16;
// a ring in plan between two insets from the room's walls, from height y0 to y1
function ringGeo(w, d, i0, i1, y0, y1) {
  const s = new THREE.Shape();
  s.moveTo(i0, i0); s.lineTo(w - i0, i0); s.lineTo(w - i0, d - i0); s.lineTo(i0, d - i0); s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(i1, i1); hole.lineTo(i1, d - i1); hole.lineTo(w - i1, d - i1); hole.lineTo(w - i1, i1); hole.closePath();
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(Math.PI / 2); // shape y -> room z, extrusion -> down
  g.translate(0, y1, 0);
  return g;
}
let glowTex = null;
function glowGradient() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = 4; c.height = 128;
  const x = c.getContext("2d"), img = x.createImageData(4, 128);
  for (let j = 0; j < 128; j++) {
    const v = Math.pow(1 - j / 127, 2.2) * 255;
    for (let i = 0; i < 4; i++) img.data.set([v, v, v, 255], (j * 4 + i) * 4);
  }
  x.putImageData(img, 0, 0);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}
// quad a-b-c-d with v = 0 along a-b (the bright edge)
function glowQuad(a, b, c, d, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = false;
  m.userData.fakeGlow = true;
  m.renderOrder = 2;
  return m;
}
function addCove(ceil, w, d, h, downlight) {
  const B = COVE_B, T0 = COVE_T, yb = h - T0;
  ceil.userData.cove = { B, yb, w, d, h };
  const band = new THREE.Mesh(ringGeo(w, d, -0.05, B, yb, h), M.ceiling);
  const lip = new THREE.Mesh(ringGeo(w, d, B - 0.001, B + 0.07, yb, yb + 0.035), M.ceiling);
  const strip = new THREE.Mesh(ringGeo(w, d, B + 0.012, B + 0.03, yb + 0.035, yb + 0.042), M.strip);
  for (const m of [band, lip]) { m.castShadow = m.receiveShadow = true; ceil.add(m); }
  strip.castShadow = false;
  ceil.add(strip);
  // real-time stand-in for the light the strip throws (path tracing gets the real thing)
  const mat = (M.coveGlow ||= new THREE.MeshBasicMaterial({
    map: glowGradient(), color: 0xffc98a, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
  const P = [[B, B], [w - B, B], [w - B, d - B], [B, d - B]];
  const inward = [[0, 1], [-1, 0], [0, -1], [1, 0]];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = P[i], [x1, z1] = P[(i + 1) % 4], [nx, nz] = inward[i];
    const e = 0.003, r = 0.55, y0 = yb + 0.04;
    // up the band's inner face
    ceil.add(glowQuad([x0 + nx * e, y0, z0 + nz * e], [x1 + nx * e, y0, z1 + nz * e], [x1 + nx * e, h, z1 + nz * e], [x0 + nx * e, h, z0 + nz * e], mat));
    // across the raised centre
    const yc = h - 0.003;
    ceil.add(glowQuad([x0, yc, z0], [x1, yc, z1], [x1 + nx * r, yc, z1 + nz * r], [x0 + nx * r, yc, z0 + nz * r], mat));
  }
  // downlights along the band, set in from each wall
  const c = B / 2, y = yb - 0.002;
  const run = (len) => { const n = Math.max(1, Math.round((len - 2 * B) / 1.25)); return Array.from({ length: n }, (_, k) => B + ((k + 0.5) / n) * (len - 2 * B)); };
  for (const x of run(w)) { downlight(x, y, c); downlight(x, y, d - c); }
  for (const z of run(d)) { downlight(c, y, z); downlight(w - c, y, z); }
}

// models: { id: Promise<Object3D template> } supplied by the viewer (GLTF cache)
export function buildRoom(def, size, { wallTileMat, floorMat, getModel }) {
  const { w, d, h } = size;
  const root = new THREE.Group();
  const walls = wallsOf(w, d);
  const out = { root, walls, tileWallMeshes: [], skirtings: [], wallMeshes: {}, ceiling: null, mirrors: [], pending: [], wallItems: {} };
  const tileWalls = def.tileWalls === "all" ? ["N", "E", "S", "W"] : def.tileWalls || [];

  for (const [key, W] of Object.entries(walls)) {
    const ops = openingsOn({ ...def, size }, key, W);
    const geo = wallGeometry(W.L, h, ops);
    const tiled = tileWalls.includes(key);
    const mesh = new THREE.Mesh(geo, [tiled ? wallTileMat : M.paint, M.paint, M.white]);
    mesh.applyMatrix4(frameMatrix(W));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.wall = key;
    root.add(mesh);
    out.wallMeshes[key] = mesh;
    if (tiled) out.tileWallMeshes.push(mesh);
    const extras = new THREE.Group();
    extras.applyMatrix4(frameMatrix(W));
    extras.userData.wall = key;
    for (const o of ops) extras.add(o.type === "door" ? doorLeaf(o) : windowFrame(o, o.type === "glass"));
    // skirting between door openings
    let u = 0;
    const doors = ops.filter((o) => o.y0 <= 0.001);
    for (const seg of [...doors.map((o) => [u, (u = o.u1, o.u0)]), [u, W.L]]) {
      const [a, b] = seg;
      if (b - a < 0.05) continue;
      const sk = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.08, 0.012), M.white);
      sk.position.set((a + b) / 2, 0.04, 0.006);
      sk.castShadow = sk.receiveShadow = true;
      sk.userData.tiledWall = tiled;
      sk.userData.wall = key;
      extras.add(sk);
      out.skirtings.push(sk);
    }
    root.add(extras);
    out.wallMeshes[key].userData.extras = extras;
  }

  // floor: tile coordinates in metres, centred on the room
  const fg = new THREE.PlaneGeometry(w + 2 * T, d + 2 * T);
  fg.rotateX(-Math.PI / 2);
  fg.translate(w / 2, 0, d / 2);
  const fp = fg.attributes.position, fu = fg.attributes.uv;
  for (let i = 0; i < fp.count; i++) fu.setXY(i, fp.getX(i) - w / 2, -(fp.getZ(i) - d / 2));
  const floor = new THREE.Mesh(fg, floorMat);
  floor.receiveShadow = true;
  floor.userData.floor = true;
  root.add(floor);
  out.floor = floor;

  // ceiling with recessed downlights
  const cg = new THREE.PlaneGeometry(w + 2 * T, d + 2 * T);
  cg.rotateX(Math.PI / 2);
  cg.translate(w / 2, h, d / 2);
  const ceil = new THREE.Mesh(cg, M.ceiling);
  ceil.receiveShadow = true;
  ceil.castShadow = true;
  const downlight = (x, y, z) => {
    const dl = new THREE.Mesh(new THREE.CircleGeometry(0.04, 24), M.light);
    dl.rotation.x = Math.PI / 2;
    dl.position.set(x, y, z);
    dl.userData.downlight = true;
    ceil.add(dl);
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.05, 24), M.white);
    rim.rotation.x = Math.PI / 2;
    rim.position.copy(dl.position);
    ceil.add(rim);
  };
  if (def.cove) addCove(ceil, w, d, h, downlight);
  else if (!def.noDownlights) {
    const nx = Math.max(1, Math.round(w / 1.4)), nz = Math.max(1, Math.round(d / 1.4));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) downlight(((i + 0.5) / nx) * w, h - 0.002, ((j + 0.5) / nz) * d);
  }
  root.add(ceil);
  out.ceiling = ceil;

  // furniture
  for (const it of def.items || []) {
    const W = it.wall ? walls[it.wall] : null;
    const place = (obj0) => {
      let obj = obj0;
      if (it.scale) obj.scale.multiplyScalar(it.scale);
      if (W) placeOnWall(obj, W, along(it, W.L), it.off ?? 0, it.y ?? 0, ((it.rot ?? 0) * Math.PI) / 180);
      else {
        // free-standing: centre it on its spot
        const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3());
        const holder = new THREE.Group();
        obj.position.x -= c.x; obj.position.z -= c.z;
        holder.add(obj);
        obj = holder;
        obj.position.set((it.at?.[0] ?? 0.5) * w + (it.dx ?? 0), it.y ?? 0, (it.at?.[1] ?? 0.5) * d + (it.dz ?? 0));
        obj.rotation.y = ((it.rot ?? 0) * Math.PI) / 180;
      }
      if (it.ceiling) obj.position.y = h;
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.castShadow !== false && !it.noShadow; o.receiveShadow = true; } });
      root.add(obj);
      // things hung on a wall disappear with it in the top-down view
      if (it.wall && ((it.y ?? 0) > 0.5 || it.fx === "curtain")) (out.wallItems[it.wall] ||= []).push(obj);
      return obj;
    };
    if (it.model) {
      out.pending.push(getModel(it.model).then((tpl) => place(tpl.clone(true))));
    } else if (it.fx) {
      const obj = FX[it.fx](...(typeof it.args === "function" ? it.args(size) : it.args || []));
      place(obj);
      if (it.fx === "mirrorPanel") out.mirrors.push({ obj, w: it.args[0], h: it.args[1] });
    }
  }
  return out;
}
