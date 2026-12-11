import * as THREE from "three";
import { SHOP, TILES, SCENES, START } from "./scenes.js";
import { lang, t, L, setLang, applyStatic } from "./i18n.js";

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;

// ---------- renderer ----------
const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
const loader = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

// Pixel (u, v) on the panorama <-> view direction. u=0.5 looks down -Z.
function dirFromUV(u, v, out = new THREE.Vector3()) {
  const lon = (u - 0.5) * 2 * Math.PI;
  const lat = (0.5 - v) * Math.PI;
  return out.set(Math.cos(lat) * Math.sin(lon), Math.sin(lat), -Math.cos(lat) * Math.cos(lon));
}

const blank = new THREE.DataTexture(new Uint8Array([0, 128, 0, 255]), 1, 1);
blank.needsUpdate = true;

const material = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    uPano: { value: blank },
    uMask: { value: blank },
    uHasFloor: { value: 0 },
    uTileA: { value: blank },
    uTileB: { value: blank },
    uWeightA: { value: 0 }, // how much of tile A covers the floor
    uWeightB: { value: 0 },
    uMetersA: { value: 1 },
    uMetersB: { value: 1 },
    uToneA: { value: 1 },
    uToneB: { value: 1 },
    uCamH: { value: 1.55 },
    uYaw: { value: 0 },
    uCompare: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec3 vDir;
    uniform sampler2D uPano, uMask, uTileA, uTileB;
    uniform float uHasFloor, uWeightA, uWeightB, uMetersA, uMetersB, uToneA, uToneB, uCamH, uYaw, uCompare;
    const float PI = 3.14159265;

    vec3 tile(sampler2D t, vec2 p, float meters, float tone, float shade) {
      return texture2D(t, p / meters).rgb * tone * shade;
    }

    void main() {
      vec3 d = normalize(vDir);
      vec2 uv = vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI);
      vec3 col = texture2D(uPano, uv).rgb;

      if (uHasFloor > 0.5 && d.y < -0.015) {
        vec4 m = texture2D(uMask, uv);
        float cover = m.r * (1.0 - uCompare);
        if (cover > 0.001) {
          // where this view ray meets the floor plane, in metres
          vec2 p = d.xz * (uCamH / -d.y);
          float c = cos(uYaw), s = sin(uYaw);
          p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
          // keep the photo's sunlight and soft shadows (0.5 = average floor)
          float shade = m.g * 2.0;
          vec3 floorCol = col;
          if (uWeightA > 0.001) floorCol = mix(floorCol, tile(uTileA, p, uMetersA, uToneA, shade), uWeightA);
          if (uWeightB > 0.001) floorCol = mix(floorCol, tile(uTileB, p, uMetersB, uToneB, shade), uWeightB);
          col = mix(col, floorCol, cover);
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const sphere = new THREE.Mesh(new THREE.SphereGeometry(10, 96, 64), material);
scene.add(sphere);

// ---------- view state ----------
const view = { lon: 0, lat: 0, fov: 75, vlon: 0, vlat: 0 };
const look = new THREE.Vector3();
// fov is vertical, so a tall phone screen needs a larger one to see as much
const portrait = () => innerHeight > innerWidth;
function applyView() {
  view.lat = Math.max(-85, Math.min(85, view.lat));
  view.fov = Math.max(30, Math.min(portrait() ? 115 : 95, view.fov));
  const la = view.lat * DEG, lo = view.lon * DEG;
  look.set(Math.cos(la) * Math.sin(lo), Math.sin(la), -Math.cos(la) * Math.cos(lo));
  camera.lookAt(look);
  if (camera.fov !== view.fov) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
}
function setViewUV(u, v, fov) {
  view.lon = (u - 0.5) * 360;
  view.lat = (0.5 - v) * 180;
  if (fov) view.fov = portrait() ? fov + 30 : fov;
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---------- textures ----------
const cache = new Map();
function tex(url, { mips = false } = {}) {
  if (!cache.has(url)) {
    cache.set(url, new Promise((res, rej) => loader.load(url, (t) => {
      t.colorSpace = THREE.NoColorSpace; // shader works in the photo's own sRGB values
      if (mips) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = maxAniso;
      } else {
        t.generateMipmaps = false; // no seam artefacts where the panorama wraps
        t.minFilter = THREE.LinearFilter;
      }
      res(t);
    }, undefined, rej)));
  }
  return cache.get(url);
}

// ---------- tiles ----------
const tileState = { current: "original", anim: null };
function tileById(id) { return TILES.find((t) => t.id === id); }

async function chooseTile(id) {
  const next = tileById(id);
  if (!next || id === tileState.current) return;
  const u = material.uniforms;
  // collapse whatever is showing into slot A, then fade slot B in on top
  if (u.uWeightB.value > 0.5) {
    u.uTileA.value = u.uTileB.value; u.uMetersA.value = u.uMetersB.value; u.uToneA.value = u.uToneB.value;
    u.uWeightA.value = u.uWeightB.value;
  }
  u.uWeightB.value = 0;
  tileState.current = id;
  renderTileList();
  if (next.tex) {
    u.uTileB.value = await tex(next.tex, { mips: true });
    u.uMetersB.value = next.meters; u.uToneB.value = next.tone ?? 1;
    tileState.anim = { t0: performance.now() };
  } else {
    tileState.anim = { t0: performance.now(), from: u.uWeightA.value, fromB: u.uWeightB.value, toOriginal: true };
  }
}
function stepTileAnim(now) {
  const a = tileState.anim;
  if (!a) return;
  const k = Math.min(1, (now - a.t0) / 450);
  const e = k * k * (3 - 2 * k);
  const u = material.uniforms;
  if (a.toOriginal) { u.uWeightA.value = a.from * (1 - e); u.uWeightB.value = a.fromB * (1 - e); }
  else u.uWeightB.value = e;
  if (k >= 1) tileState.anim = null;
}

function renderTileList() {
  const list = $("tileList");
  list.innerHTML = "";
  for (const tl of TILES) {
    const b = document.createElement("button");
    b.className = "tile" + (tl.id === tileState.current ? " active" : "");
    const sw = tl.tex ? `url(${tl.tex})` : `url(${SCENES[current].pano})`;
    const pos = tl.tex ? "center" : "62% 88%";
    const size = tl.tex ? "cover" : "600% 300%";
    b.innerHTML = `<span class="sw" style="background-image:${sw};background-position:${pos};background-size:${size}"></span>
      <span><div class="nm">${L(tl.name)}</div><div class="sp">${L(tl.spec)}</div></span>`;
    b.onclick = () => chooseTile(tl.id);
    list.appendChild(b);
  }
  $("btnAskTile").hidden = tileState.current === "original";
}

// ---------- scenes & hotspots ----------
let current = null;
let hotspotEls = [];
const tmp = new THREE.Vector3();

function buildHotspots(sc) {
  const root = $("hotspots");
  root.innerHTML = "";
  hotspotEls = sc.hotspots.map((h) => {
    const el = document.createElement("button");
    el.className = "hs " + h.type;
    const icon = h.type === "go" ? "➜" : h.type === "tiles" ? "◩" : "i";
    const label = L(h.label || h.title);
    el.innerHTML = `<span class="dot">${icon}</span><span class="lbl">${label}</span>`;
    el.onclick = (e) => { e.stopPropagation(); onHotspot(h); };
    root.appendChild(el);
    return { el, dir: dirFromUV(h.u, h.v) };
  });
}

function placeHotspots() {
  const w = innerWidth, h = innerHeight;
  for (const { el, dir } of hotspotEls) {
    tmp.copy(dir).applyMatrix4(camera.matrixWorldInverse);
    if (tmp.z > -0.05) { el.style.display = "none"; continue; }
    tmp.applyMatrix4(camera.projectionMatrix);
    el.style.display = "";
    el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px) translate(-50%, -50%)`;
  }
}

function onHotspot(h) {
  stopSpin();
  if (h.type === "go") goTo(h.to, h);
  else if (h.type === "tiles") { $("tilePanel").hidden = false; flashPanel(); }
  else showInfo(h);
}

function flashPanel() {
  const p = $("tilePanel");
  p.animate([{ boxShadow: "0 0 0 3px #e2b46c" }, { boxShadow: "0 0 0 0 transparent" }], { duration: 900 });
}

async function loadScene(id) {
  const sc = SCENES[id];
  const pano = await tex(sc.pano);
  const u = material.uniforms;
  u.uPano.value = pano;
  if (sc.floor) {
    u.uMask.value = await tex(sc.floor.mask);
    u.uHasFloor.value = 1;
    u.uCamH.value = sc.floor.cameraHeight;
    u.uYaw.value = (sc.floor.yaw || 0) * DEG;
  } else {
    u.uHasFloor.value = 0;
  }
  current = id;
  setViewUV(sc.view.u, sc.view.v, sc.view.fov);
  view.vlon = view.vlat = 0;
  buildHotspots(sc);
  $("tilePanel").hidden = !sc.floor;
  if (sc.floor) renderTileList();
  $("sceneTitle").textContent = L(sc.title);
  document.querySelectorAll(".scenes button").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
  history.replaceState(null, "", `#${id}`);
}

let busy = false;
async function goTo(id, fromHotspot) {
  if (busy || id === current || !SCENES[id]) return;
  busy = true;
  hideInfo();
  // swing toward the doorway and push in, then fade across
  if (fromHotspot) {
    const targetLon = (fromHotspot.u - 0.5) * 360;
    const startLon = view.lon, startLat = view.lat, startFov = view.fov;
    const dLon = ((targetLon - startLon + 540) % 360) - 180;
    const targetLat = (0.5 - fromHotspot.v) * 180;
    await tween(500, (e) => {
      view.lon = startLon + dLon * e;
      view.lat = startLat + (targetLat - startLat) * e;
      view.fov = startFov + (45 - startFov) * e;
    });
  }
  $("fade").classList.add("on");
  await Promise.all([wait(350), tex(SCENES[id].pano)]);
  await loadScene(id);
  const endFov = view.fov;
  view.fov = endFov + 12;
  $("fade").classList.remove("on");
  await tween(700, (e) => { view.fov = endFov + 12 * (1 - e); });
  busy = false;
}

function tween(ms, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      fn(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
      k < 1 ? requestAnimationFrame(step) : res();
    };
    requestAnimationFrame(step);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- info card & contact ----------
let infoShown = null;
function showInfo(h) {
  infoShown = h;
  $("infoTitle").textContent = L(h.title);
  $("infoSpec").textContent = L(h.spec);
  $("infoText").textContent = L(h.text);
  $("infoCard").hidden = false;
}
function hideInfo() { $("infoCard").hidden = true; infoShown = null; }
$("infoClose").onclick = hideInfo;
$("infoAsk").onclick = () => toast(L(SHOP.contact), 4000);
$("btnAskTile").onclick = () => toast(L(SHOP.contact), 4000);

let toastTimer;
function toast(msg, ms = 2200) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), ms);
}

// ---------- compare (hold to see the original floor) ----------
const cmp = $("btnCompare");
const hold = (on) => (e) => {
  e.preventDefault();
  material.uniforms.uCompare.value = on ? 1 : 0;
  cmp.classList.toggle("held", on);
};
cmp.addEventListener("pointerdown", hold(true));
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => cmp.addEventListener(ev, hold(false)));

// ---------- drag / pinch / wheel ----------
const pointers = new Map();
let lastPinch = 0, moved = 0, lastInput = performance.now();
const hint = $("hint");

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.classList.add("dragging");
  view.vlon = view.vlat = 0;
  moved = 0;
  touchInput();
});
canvas.addEventListener("pointermove", (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    p.x = e.clientX; p.y = e.clientY;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch) view.fov *= lastPinch / dist;
    lastPinch = dist;
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  const k = view.fov / innerHeight;
  view.lon -= dx * k;
  view.lat += dy * k;
  view.vlon = -dx * k; view.vlat = dy * k;
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved > 30) hint.classList.add("off");
  touchInput();
});
const release = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinch = 0;
  if (!pointers.size) canvas.classList.remove("dragging");
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("click", () => { if (moved < 6) hideInfo(); });
canvas.addEventListener("wheel", (e) => { e.preventDefault(); view.fov *= Math.exp(e.deltaY * 0.001); touchInput(); }, { passive: false });

addEventListener("keydown", (e) => {
  const step = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[e.key];
  if (step) { view.lon += step[0]; view.lat += step[1]; touchInput(); }
  if (e.key === "Escape") hideInfo();
});

function touchInput() { lastInput = performance.now(); }

// ---------- auto spin ----------
let spin = true;
function stopSpin() { touchInput(); }
$("btnSpin").classList.add("on");
$("btnSpin").onclick = () => { spin = !spin; $("btnSpin").classList.toggle("on", spin); touchInput(); };

// ---------- gyroscope ----------
let gyro = null;
$("btnGyro").onclick = async () => {
  if (gyro) { removeEventListener("deviceorientation", onOrient); gyro = null; $("btnGyro").classList.remove("on"); return; }
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
      if ((await DeviceOrientationEvent.requestPermission()) !== "granted") throw new Error("denied");
    }
  } catch { toast(t("gyroDenied")); return; }
  gyro = { base: null };
  addEventListener("deviceorientation", onOrient);
  $("btnGyro").classList.add("on");
  setTimeout(() => { if (gyro && !gyro.base) toast(t("gyroNone")); }, 1500);
};
function onOrient(e) {
  if (e.alpha == null) return;
  const angle = (screen.orientation && screen.orientation.angle) || 0;
  const pitch = angle === 0 ? e.beta - 90 : angle === 90 ? -e.gamma - 90 : e.gamma - 90;
  const yaw = -e.alpha;
  if (!gyro.base) gyro.base = { yaw, lon: view.lon };
  view.lon = gyro.base.lon + (yaw - gyro.base.yaw);
  view.lat = Math.max(-85, Math.min(85, pitch < -90 ? pitch + 180 : pitch));
  touchInput();
}

// ---------- fullscreen ----------
$("btnFull").onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast(t("noFull")));
};

// ---------- scene bar ----------
function buildSceneBar() {
  const bar = $("sceneBar");
  bar.innerHTML = "";
  for (const [id, sc] of Object.entries(SCENES)) {
    const b = document.createElement("button");
    b.dataset.id = id;
    b.classList.toggle("active", id === current);
    b.innerHTML = `<span class="thumb" style="background-image:url(${sc.pano})"></span>${L(sc.title)}`;
    b.onclick = () => goTo(id);
    bar.appendChild(b);
  }
}

// ---------- language ----------
function applyLang() {
  applyStatic();
  $("btnLang").textContent = lang === "zh" ? "EN" : "中";
  $("tagline").textContent = L(SHOP.tagline);
  buildSceneBar();
  if (!current) return;
  const sc = SCENES[current];
  $("sceneTitle").textContent = L(sc.title);
  buildHotspots(sc);
  if (sc.floor) renderTileList();
  if (infoShown) showInfo(infoShown);
}
$("btnLang").onclick = () => { setLang(lang === "zh" ? "en" : "zh"); applyLang(); };

// ---------- loop ----------
function frame(now) {
  if (!pointers.size && !gyro) {
    // gentle inertia after a flick
    view.lon += view.vlon; view.lat += view.vlat;
    view.vlon *= 0.92; view.vlat *= 0.92;
    if (spin && !busy && now - lastInput > 5000) view.lon += 0.03;
  }
  stepTileAnim(now);
  applyView();
  renderer.render(scene, camera);
  placeHotspots();
  requestAnimationFrame(frame);
}

// ---------- boot ----------
$("shopName").textContent = SHOP.name;
applyLang();
const first = SCENES[location.hash.slice(1)] ? location.hash.slice(1) : START;
loadScene(first)
  .then(() => {
    $("loader").classList.add("off");
    requestAnimationFrame(frame);
    setTimeout(() => hint.classList.add("off"), 6000);
    // warm the cache for the other rooms and the tiles
    Object.values(SCENES).forEach((s) => { tex(s.pano); if (s.floor) tex(s.floor.mask); });
    TILES.forEach((t) => t.tex && tex(t.tex, { mips: true }));
  })
  .catch((err) => { $("loadText").textContent = t("loadFail"); console.error(err); });

// handy from the browser console when placing hotspots: tileTour.view
window.tileTour = { view, goTo, chooseTile };

addEventListener("hashchange", () => { const id = location.hash.slice(1); if (SCENES[id] && id !== current) goTo(id); });
