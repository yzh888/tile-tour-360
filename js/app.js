import * as THREE from "three";
import { SHOP, ROOMS, GROUPS, START, TILES, FINISH, LAYOUT } from "./catalog.js?v=25";
import { lang, t, L, setLang, applyStatic } from "./i18n.js?v=25";
import { buildSheet, swatch, loadImage, cropToTile } from "./tilesheet.js?v=25";
import { LUT_N, G, roomGeometry, shadingMask } from "./analyze.js?v=25";

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;
const isPhone = () => innerWidth <= 760;

// ================================================================ renderer
const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const scene = new THREE.Scene();

const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
blank.needsUpdate = true;
const lutTex = new THREE.DataTexture(new Float32Array(LUT_N * 4), LUT_N, 1, THREE.RGBAFormat, THREE.FloatType);
lutTex.minFilter = lutTex.magFilter = THREE.NearestFilter;
lutTex.needsUpdate = true;

const U = {
  uMode: { value: 0 }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
  uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uFoc: { value: new THREE.Vector2(1, 1) }, uPitch: { value: 0 }, uRoll: { value: 0 },
  uImg: { value: blank }, uBlur: { value: blank }, uMask: { value: blank }, uLut: { value: lutTex },
  uWalls: { value: 0 }, uCamH: { value: 1.6 }, uCeilH: { value: 2.8 }, uCompare: { value: 0 }, uExposure: { value: 1 },
  uFloorRot: { value: 0 }, uFloorOrigin: { value: new THREE.Vector2() },
  uF0: { value: blank }, uF1: { value: blank }, uW0: { value: blank }, uW1: { value: blank },
  uF0p: { value: new THREE.Vector4(1, 1, 0, 1) }, uF1p: { value: new THREE.Vector4(1, 1, 0, 1) },
  uW0p: { value: new THREE.Vector4(1, 1, 0, 1) }, uW1p: { value: new THREE.Vector4(1, 1, 0, 1) },
  uFw: { value: new THREE.Vector2() }, uWw: { value: new THREE.Vector2() }, uFr: { value: new THREE.Vector2() },
  uBg: { value: new THREE.Vector3(0.055, 0.051, 0.043) },
};

const material = new THREE.ShaderMaterial({
  uniforms: U,
  depthTest: false,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec2 vNdc;
    void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vNdc;
    uniform float uMode, uPitch, uRoll, uWalls, uCamH, uCeilH, uCompare, uFloorRot, uExposure;
    uniform mat4 uInvProj, uCamWorld;
    uniform vec4 uRect, uF0p, uF1p, uW0p, uW1p;
    uniform vec2 uFoc, uFloorOrigin, uFw, uWw, uFr;
    uniform vec3 uBg;
    uniform sampler2D uImg, uBlur, uMask, uLut, uF0, uF1, uW0, uW1;
    const float PI = 3.14159265;
    const float LN = ${LUT_N.toFixed(1)};

    vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
    vec2 panoUV(vec3 d) { return vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI); }
    vec3 photoDir(vec2 uv) {
      float x0 = (uv.x - 0.5) / uFoc.x, y0 = (uv.y - 0.5) / uFoc.y, c = cos(uPitch), s = sin(uPitch);
      float cr = cos(uRoll), sr = sin(uRoll);
      float x = x0 * cr - y0 * sr, y = x0 * sr + y0 * cr;
      return normalize(vec3(x, y * c + s, y * s - c));
    }
    // direction -> image uv, plus how safely inside the image it is
    vec3 toUV(vec3 d) {
      if (uMode < 0.5) return vec3(panoUV(d), 1.0);
      float c = cos(uPitch), s = sin(uPitch);
      float y = d.y * c + d.z * s, z = -d.y * s + d.z * c;
      if (z > -1e-3) return vec3(0.0);
      float cr = cos(uRoll), sr = sin(uRoll);
      vec2 uv = vec2(0.5 + uFoc.x * (d.x * cr + y * sr) / -z, 0.5 + uFoc.y * (-d.x * sr + y * cr) / -z);
      float ok = smoothstep(0.0, 0.05, uv.x) * smoothstep(1.0, 0.95, uv.x) * smoothstep(0.0, 0.05, uv.y) * smoothstep(1.0, 0.95, uv.y);
      return vec3(uv, ok);
    }
    // distance to the wall and position along it, for an azimuth
    vec2 lut(float th) {
      float x = (th + PI) / (2.0 * PI) * LN - 0.5;
      float i0 = floor(x), f = x - i0;
      vec4 A = texture2D(uLut, vec2((mod(i0, LN) + 0.5) / LN, 0.5));
      vec4 B = texture2D(uLut, vec2((mod(i0 + 1.0, LN) + 0.5) / LN, 0.5));
      if (A.x <= 0.0 || B.x <= 0.0) return A.x > 0.0 ? A.xy : B.xy;
      float arc = abs(B.y - A.y) > 0.5 ? (f < 0.5 ? A.y : B.y) : mix(A.y, B.y, f);
      return vec2(mix(A.x, B.x, f), arc);
    }
    // what a polished floor mirrors: the wall straight across, else the room far away
    vec4 reflection(vec3 d, float rp, float hz, float gloss) {
      vec3 rd = vec3(d.x, -d.y, d.z);
      if (uWalls > 0.5) {
        vec2 w = lut(atan(d.x, -d.z));
        if (w.x > rp) {
          float yw = min((w.x - rp) * (-d.y / hz), uCeilH);
          rd = normalize(vec3(d.x / hz * w.x, yw - uCamH, d.z / hz * w.x));
        }
      }
      vec3 u = toUV(rd);
      float bias = mix(3.2, 0.2, clamp(gloss * 2.4, 0.0, 1.0));
      return vec4(texture2D(uBlur, u.xy, bias).rgb, u.z);
    }

    void main() {
      vec3 d; vec2 uv;
      if (uMode < 0.5) {
        vec4 v = uInvProj * vec4(vNdc, 1.0, 1.0);
        d = normalize((uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz);
        uv = panoUV(d);
      } else {
        uv = (gl_FragCoord.xy - uRect.xy) / uRect.zw;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) { gl_FragColor = vec4(uBg, 1.0); return; }
        d = photoDir(uv);
      }
      vec3 col = texture2D(uImg, uv).rgb;
      vec4 m = texture2D(uMask, uv);
      // the mask's lighting also contains the old surface's own colour (dark doors, rugs),
      // so it is softened: walls more than floors, where real shadows matter more
      float shade = pow(max(m.g * 2.0, 0.05), 0.8) * uExposure;
      float wshade = pow(max(m.g * 2.0, 0.05), 0.5) * uExposure;
      float on = 1.0 - uCompare;
      float hz = length(d.xz);

      float fw = uFw.x + uFw.y;
      if (m.r > 0.004 && d.y < -0.008 && fw > 0.001 && on > 0.5) {
        vec2 p = d.xz * (uCamH / -d.y);
        vec2 q = rot(p, uFloorRot) - uFloorOrigin;
        vec3 c0 = texture2D(uF0, rot(q, uFr.x) / uF0p.xy).rgb * uF0p.w;
        vec3 c1 = texture2D(uF1, rot(q, uFr.y) / uF1p.xy).rgb * uF1p.w;
        vec3 tc = (c0 * uFw.x + c1 * uFw.y) * shade;
        float gloss = (uF0p.z * uFw.x + uF1p.z * uFw.y) / fw;
        if (gloss > 0.001) {
          float F = 0.04 + 0.96 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 5.0);
          vec4 r = reflection(d, uCamH * hz / -d.y, hz, gloss);
          float amt = gloss * (0.4 + 0.6 * F) * r.a;
          tc = mix(tc, r.rgb * fw, amt);
        }
        col = mix(col, col * (1.0 - fw) + tc, m.r);
      }

      float ww = uWw.x + uWw.y;
      if (uWalls > 0.5 && m.b > 0.004 && ww > 0.001 && on > 0.5 && hz > 1e-4) {
        vec2 w = lut(atan(d.x, -d.z));
        float y = uCamH + d.y * (w.x / hz);
        if (w.x > 0.0 && y > -0.05) {
          vec2 q = vec2(w.y, y);
          vec3 c0 = texture2D(uW0, q / uW0p.xy).rgb * uW0p.w;
          vec3 c1 = texture2D(uW1, q / uW1p.xy).rgb * uW1p.w;
          float gloss = (uW0p.z * uWw.x + uW1p.z * uWw.y) / ww;
          float sh = wshade * (1.0 + gloss * 0.8 * max(m.g * 2.0 - 1.0, 0.0));
          vec3 tc = (c0 * uWw.x + c1 * uWw.y) * sh;
          col = mix(col, col * (1.0 - ww) + tc, m.b);
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
quad.frustumCulled = false;
scene.add(quad);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ================================================================ textures
function imageTexture(img, { mips = false, repeat = false } = {}) {
  const tx = img instanceof HTMLCanvasElement ? new THREE.CanvasTexture(img) : new THREE.Texture(img);
  tx.colorSpace = THREE.NoColorSpace; // the shader works in the photo's own sRGB values
  if (repeat) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = maxAniso; }
  if (!mips) { tx.generateMipmaps = false; tx.minFilter = THREE.LinearFilter; }
  tx.needsUpdate = true;
  return tx;
}
function smallCanvas(img, w, h) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  cv.getContext("2d").drawImage(img, 0, 0, w, h);
  return cv;
}
// how bright the room is overall, judged from its (usually light) walls
function exposureFrom(imgCanvas, maskCanvas) {
  const a = imgCanvas.getContext("2d").getImageData(0, 0, imgCanvas.width, imgCanvas.height).data;
  const m = maskCanvas.getContext("2d").getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
  let s = 0, n = 0, sf = 0, nf = 0;
  for (let i = 0; i < m.length; i += 4) {
    const l = (0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]) / 255;
    if (m[i + 2] > 128) { s += l; n++; }
    if (m[i] > 128) { sf += l; nf++; }
  }
  const e = n > 200 ? s / n / 0.7 : nf > 200 ? sf / nf / 0.42 : 1;
  return Math.max(0.5, Math.min(1.12, e));
}

// ================================================================ tiles
const SURF = {
  floor: { cur: "original", anim: null, tex: ["uF0", "uF1"], p: ["uF0p", "uF1p"], w: "uFw" },
  wall: { cur: "original", anim: null, tex: ["uW0", "uW1"], p: ["uW0p", "uW1p"], w: "uWw" },
};
const sheetCache = new Map();
function sheetTexture(tile) {
  if (!sheetCache.has(tile.id)) {
    const p = buildSheet(tile, 7, { maxPx: useHD ? 4096 : 2048 })
      .then(({ canvas: cv, size }) => ({ tex: imageTexture(cv, { mips: true, repeat: true }), size }));
    sheetCache.set(tile.id, p);
    p.catch(() => sheetCache.delete(tile.id)); // try again next time
    // big sheets take ~90 MB of GPU memory each: keep only the few most recent
    if (sheetCache.size > 6) {
      const inUse = new Set(["uF0", "uF1", "uW0", "uW1"].map((k) => U[k].value));
      for (const [id, q] of sheetCache) {
        if (sheetCache.size <= 6) break;
        if (id === tile.id) continue;
        q.then(({ tex }) => { if (!inUse.has(tex)) { tex.dispose(); sheetCache.delete(id); } });
        break;
      }
    }
  }
  return sheetCache.get(tile.id);
}
const allTiles = () => [...TILES, ...myTiles];
const tileById = (id) => allTiles().find((x) => x.id === id);

async function chooseTile(surface, id) {
  const S = SURF[surface];
  if (id === S.cur) return;
  S.cur = id;
  renderPanel();
  const w = U[S.w].value;
  // collapse what is showing into slot 0, fade slot 1 in on top
  if (w.y > 0.5) {
    U[S.tex[0]].value = U[S.tex[1]].value;
    U[S.p[0]].value.copy(U[S.p[1]].value);
    if (surface === "floor") U.uFr.value.x = U.uFr.value.y;
    w.x = w.y;
  }
  w.y = 0;
  const tile = tileById(id);
  if (!tile) { S.anim = { t0: performance.now(), from: w.x, out: true }; return; }
  const { tex, size } = await sheetTexture(tile);
  if (S.cur !== id) return; // picked something else meanwhile
  U[S.tex[1]].value = tex;
  U[S.p[1]].value.set(size[0], size[1], FINISH[tile.finish]?.gloss ?? 0, tile.tone ?? 1);
  if (surface === "floor") U.uFr.value.y = tile.layout === "diagonal" ? 45 * DEG : 0;
  S.anim = { t0: performance.now() };
}
function stepTiles(now) {
  for (const S of Object.values(SURF)) {
    const a = S.anim;
    if (!a) continue;
    const k = Math.max(0, Math.min(1, (now - a.t0) / 450)), e = k * k * (3 - 2 * k), w = U[S.w].value;
    if (a.out) w.x = a.from * (1 - e);
    else { w.y = e; w.x = Math.min(w.x, 1 - e); }
    if (k >= 1) S.anim = null;
  }
}

// ---- visitor's own tiles, kept in this browser
let myTiles = [];
function loadMyTiles() {
  try {
    const raw = JSON.parse(localStorage.getItem("tt-mytiles") || "[]");
    myTiles = raw.map(fromStored);
  } catch { myTiles = []; }
}
function fromStored(s) {
  const img = new Image();
  img.src = s.data;
  return {
    id: s.id, mine: true, surface: s.surface, name: { zh: s.name, en: s.name }, size: s.size, finish: s.finish,
    layout: s.layout, grout: { mm: 2, color: s.grout }, single: true, flip: true, jitter: 0.01, img, thumbData: s.data, stored: s,
  };
}
function saveMyTiles() {
  try { localStorage.setItem("tt-mytiles", JSON.stringify(myTiles.map((x) => x.stored))); } catch { /* storage full */ }
}

// ================================================================ rooms
let room = null; // { kind: "pano"|"photo", def?, ... }
let photo = null; // uploaded photo state

async function loadDemoRoom(id) {
  hideNudge();
  const def = ROOMS.find((r) => r.id === id) || ROOMS[0];
  const [img, maskImg, info] = await Promise.all([loadImage(def.pano), loadImage(def.mask), fetch(def.room).then((r) => r.json())]);
  const blurCv = smallCanvas(img, 1024, 512);
  const maskSmall = smallCanvas(maskImg, 512, 256);
  const lut = new Float32Array(Uint8Array.from(atob(info.lut), (c) => c.charCodeAt(0)).buffer);
  setRoom({
    kind: "pano", def, title: def.title,
    img: imageTexture(img), blur: imageTexture(blurCv, { mips: true }), mask: imageTexture(maskImg),
    lut, camH: info.camH, ceilH: info.ceilH, floorRot: info.floorRot, floorOrigin: info.floorOrigin, hasWalls: info.hasWalls,
    exposure: exposureFrom(smallCanvas(blurCv, 512, 256), maskSmall),
    thumb: `panos/thumbs/${def.id}.jpg`,
  });
  setViewUV(def.view.u, def.view.v, 75);
  history.replaceState(null, "", `${location.search}#${def.id}`);
  // then the 8K panorama, swapped in when it arrives
  if (useHD) {
    loadImage(def.pano.replace(/\.jpg$/, ".8k.jpg")).then((hd) => {
      if (room?.def !== def) return;
      const old = room.img;
      room.img = U.uImg.value = imageTexture(hd);
      old.dispose();
    }).catch(() => {});
  }
}
// 8K needs a GPU that takes 8192 px textures; on phones only the big ones (iPhones report 16384)
const maxTex = renderer.capabilities.maxTextureSize;
const useHD = maxTex >= 8192 && (!/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || maxTex >= 16384);

function setRoom(r) {
  const old = room;
  room = r;
  U.uMode.value = r.kind === "pano" ? 0 : 1;
  U.uImg.value = r.img; U.uBlur.value = r.blur; U.uMask.value = r.mask;
  applyGeometry(r);
  U.uExposure.value = r.exposure;
  document.body.classList.toggle("photo", r.kind === "photo");
  $("roomTitle").textContent = L(r.title);
  if (old && old !== r && old.kind === "pano") { old.img.dispose(); old.blur.dispose(); old.mask.dispose(); }
  renderPanel();
  showHint();
}
function applyGeometry(r) {
  lutTex.image.data.set(r.lut);
  lutTex.needsUpdate = true;
  U.uWalls.value = r.hasWalls ? 1 : 0;
  U.uCamH.value = r.camH; U.uCeilH.value = r.ceilH;
  U.uFloorRot.value = r.floorRot;
  U.uFloorOrigin.value.set(r.floorOrigin[0], r.floorOrigin[1]);
}

let busy = false;
async function goTo(id) {
  if (busy || (room && room.def?.id === id)) return;
  busy = true;
  $("fade").classList.add("on");
  await wait(350);
  try { await loadDemoRoom(id); } catch (e) { console.error(e); toast(t("loadFail")); }
  const endFov = view.fov;
  view.fov = endFov + 12;
  $("fade").classList.remove("on");
  await tween(700, (e) => { view.fov = endFov + 12 * (1 - e); });
  busy = false;
}

// ================================================================ panorama view
const view = { lon: 0, lat: 0, fov: 75, vlon: 0, vlat: 0 };
const portrait = () => innerHeight > innerWidth;
function setViewUV(u, v, fov) {
  view.lon = (u - 0.5) * 360;
  view.lat = (0.5 - v) * 180;
  view.fov = portrait() ? fov + 30 : fov;
  view.vlon = view.vlat = 0;
}
const look = new THREE.Vector3();
function applyView() {
  view.lat = Math.max(-85, Math.min(85, view.lat));
  view.fov = Math.max(30, Math.min(portrait() ? 115 : 100, view.fov));
  const la = view.lat * DEG, lo = view.lon * DEG;
  look.set(Math.cos(la) * Math.sin(lo), Math.sin(la), -Math.cos(la) * Math.cos(lo));
  camera.lookAt(look);
  if (camera.fov !== view.fov) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld();
  U.uInvProj.value.copy(camera.projectionMatrixInverse);
  U.uCamWorld.value.copy(camera.matrixWorld);
}

// ================================================================ photo view
const pv = { s: 1, x: 0, y: 0 }; // zoom and pan, CSS px
function photoArea() {
  const top = isPhone() ? 56 : 76;
  const bottom = isPhone() ? Math.round(innerHeight * 0.46) + 62 : 74;
  const right = isPhone() ? 0 : 336 + 32;
  return { x: 12, y: top, w: innerWidth - right - 24, h: innerHeight - top - bottom };
}
function photoRect() {
  const a = photoArea(), iw = photo.w, ih = photo.h;
  const base = Math.min(a.w / iw, a.h / ih);
  const w = iw * base * pv.s, h = ih * base * pv.s;
  return { left: a.x + (a.w - w) / 2 + pv.x, top: a.y + (a.h - h) / 2 + pv.y, w, h };
}
function applyPhotoView() {
  const r = photoRect(), pr = renderer.getPixelRatio();
  U.uRect.value.set(r.left * pr, (innerHeight - r.top - r.h) * pr, r.w * pr, r.h * pr);
  const pc = $("paint");
  if (!pc.hidden) Object.assign(pc.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
}

// ================================================================ uploads
async function onRoomFile(file) {
  if (!file) return;
  closeGallery(); hideLanding();
  showProgress(t("analysing"), 0);
  try {
    const img = await fileImage(file);
    const [{ analyseUpload }, { exifHfov }] = await Promise.all([import("./segment.js?v=25"), import("./lines.js?v=25")]);
    const hfov = exifHfov(await file.arrayBuffer(), img.naturalWidth / img.naturalHeight);
    const res = await analyseUpload(img, (stage, f) => {
      if (stage === "download") showProgress(t("downloading"), f * 0.7);
      else showProgress(t("analysing"), 0.7 + f * 0.3);
    }, { hfov });
    usePhoto(res);
  } catch (e) {
    console.error(e);
    toast(t("analyseFail"), 4000);
  }
  hideProgress();
}
function fileImage(file) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = URL.createObjectURL(file);
  });
}

function usePhoto(res) {
  const { room: rm } = res;
  const maskCv = document.createElement("canvas");
  maskCv.width = res.w; maskCv.height = res.h;
  maskCv.getContext("2d").putImageData(new ImageData(rm.mask, res.w, res.h), 0, 0);
  photo = {
    isPano: res.isPano, w: res.w, h: res.h, labels: rm.labels, rgba: res.rgba, cam: rm.cam,
    baseCamH: rm.camH, scale: 1, maskCv, undo: [],
  };
  const blurCv = smallCanvas(res.display, Math.min(1024, res.display.width), Math.round(Math.min(1024, res.display.width) * res.display.height / res.display.width));
  const r = {
    kind: res.isPano ? "pano" : "photo", title: { zh: t("myRoom"), en: "My room" }, mine: true,
    img: imageTexture(res.display), blur: imageTexture(blurCv, { mips: true }), mask: imageTexture(maskCv),
    lut: rm.lut, camH: rm.camH, ceilH: rm.ceilH, floorRot: rm.floorRot, floorOrigin: rm.floorOrigin, hasWalls: rm.hasWalls,
    exposure: exposureFrom(smallCanvas(res.analysis, res.w, res.h), maskCv),
    thumb: res.display.toDataURL("image/jpeg", 0.6),
  };
  if (!res.isPano) {
    U.uFoc.value.set(rm.cam.fpx / res.w, rm.cam.fpx / res.h);
    U.uPitch.value = rm.cam.pitch;
    U.uRoll.value = rm.cam.roll || 0;
    pv.s = 1; pv.x = pv.y = 0;
  } else setViewUV(0.5, 0.6, 80);
  setRoom(r);
  myRoom = r;
  $("btnAdjust").hidden = res.isPano;
  const hasF = rm.labels.some((v) => v === G.FLOOR), hasW = rm.labels.some((v) => v === G.WALL);
  if (!hasF && !hasW) toast(t("nothingFound"), 5000);
  if (!res.isPano) showNudge();
  // start with something on the floor so the effect is obvious
  if (SURF.floor.cur === "original" && hasF) chooseTile("floor", "calacatta");
  history.replaceState(null, "", location.search || location.pathname);
}
let myRoom = null;

// geometry again after tilt / scale / brush edits
function refreshPhotoGeometry(rebuildMask) {
  if (!photo || !room?.mine) return;
  if (rebuildMask) {
    const mask = shadingMask(photo.labels, photo.rgba, photo.w, photo.h, photo.isPano);
    photo.maskCv.getContext("2d").putImageData(new ImageData(mask, photo.w, photo.h), 0, 0);
    room.mask.needsUpdate = true;
  }
  const camH = photo.baseCamH * photo.scale;
  const geo = roomGeometry(photo.labels, photo.w, photo.h, photo.cam, camH);
  Object.assign(room, geo);
  applyGeometry(room);
  U.uPitch.value = photo.cam.pitch;
  U.uRoll.value = photo.cam.roll || 0;
}

// ---- adjust panel (photos)
function openAdjust() {
  $("adjustPanel").hidden = false;
  $("tiltRange").value = (photo.cam.pitch / DEG).toFixed(1);
  $("scaleRange").value = photo.scale;
  updateAdjustLabels();
}
function updateAdjustLabels() {
  $("tiltVal").textContent = `${(+$("tiltRange").value).toFixed(0)}°`;
  $("scaleVal").textContent = `${Math.round(+$("scaleRange").value * 100)}%`;
}
$("btnAdjust").onclick = () => ($("adjustPanel").hidden ? openAdjust() : closeAdjust());
$("adjustDone").onclick = () => closeAdjust();
// after an upload: offer the fix tools straight away (hidden for 15 s, or once used)
function showNudge() {
  $("fixNudge").hidden = false;
  clearTimeout(showNudge.timer);
  showNudge.timer = setTimeout(hideNudge, 15000);
}
function hideNudge() { $("fixNudge").hidden = true; }
$("fixNudgeX").onclick = hideNudge;
$("fixNudgeGo").onclick = () => {
  hideNudge();
  openAdjust();
  setFix(true);
  // start on the eraser and the outline tool: the usual problem is a wardrobe or door taken for wall
  document.querySelector('[data-brush="0"]')?.click();
  setPolyMode(true);
};
function closeAdjust() { $("adjustPanel").hidden = true; setFix(false); }
let geoTimer;
$("tiltRange").oninput = () => {
  updateAdjustLabels();
  photo.cam = { ...photo.cam, pitch: +$("tiltRange").value * DEG };
  U.uPitch.value = photo.cam.pitch;
  clearTimeout(geoTimer); geoTimer = setTimeout(() => refreshPhotoGeometry(false), 60);
};
$("scaleRange").oninput = () => {
  updateAdjustLabels();
  photo.scale = +$("scaleRange").value;
  clearTimeout(geoTimer); geoTimer = setTimeout(() => refreshPhotoGeometry(false), 60);
};

// ---- brush to fix the floor / wall areas
let brush = G.FLOOR, painting = false;
const paint = $("paint");
function setFix(on) {
  paint.hidden = !on;
  $("brushes").hidden = !on;
  $("fixHint").hidden = !on;
  $("btnFix").classList.toggle("held", on);
  if (on) { paint.width = photo.w; paint.height = photo.h; drawOverlay(); applyPhotoView(); startTapSelect(); }
  else setPolyMode(false);
}
// smart tap: SlimSAM picks out the whole surface under a tap (normal photos; panoramas keep the colour wand)
let tapSel = null;
function startTapSelect() {
  if (photo.isPano) return;
  const p = photo;
  import("./tapselect.js?v=25").then((m) => {
    tapSel = m;
    if (m.isReady(p.rgba)) return;
    if (!polyMode) $("fixHint").textContent = t("fixLoading");
    m.prepare(p.rgba, p.w, p.h).then((ok) => {
      if (photo === p && !polyMode) $("fixHint").textContent = t(ok ? "fixHintSmart" : "fixHint");
    });
  }).catch(() => {});
}
$("btnFix").onclick = () => setFix(paint.hidden);
document.querySelectorAll("[data-brush]").forEach((b) => (b.onclick = () => {
  brush = +b.dataset.brush;
  document.querySelectorAll("[data-brush]").forEach((x) => x.classList.toggle("on", x === b));
}));
$("btnUndo").onclick = () => {
  const prev = photo.undo.pop();
  if (!prev) return;
  photo.labels.set(prev);
  drawOverlay();
  refreshPhotoGeometry(true);
};
function drawOverlay() {
  const ctx = paint.getContext("2d"), img = ctx.createImageData(photo.w, photo.h), d = img.data;
  for (let i = 0; i < photo.labels.length; i++) {
    const g = photo.labels[i];
    if (g === G.FLOOR) { d[i * 4] = 226; d[i * 4 + 1] = 180; d[i * 4 + 2] = 108; d[i * 4 + 3] = 110; }
    else if (g === G.WALL) { d[i * 4] = 90; d[i * 4 + 1] = 150; d[i * 4 + 2] = 230; d[i * 4 + 3] = 90; }
  }
  ctx.putImageData(img, 0, 0);
  // the outline being drawn
  if (poly.length) {
    const s = photo.w / paint.getBoundingClientRect().width;
    ctx.strokeStyle = "#f3d89a"; ctx.fillStyle = "#f3d89a"; ctx.lineWidth = 2.5 * s;
    ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    poly.forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x, y, (i ? 4 : 7) * s, 0, Math.PI * 2); ctx.fill(); });
  }
}
// outline tool: tap the corners of an area (a wall, a wardrobe), close it on the first point
let polyMode = false, poly = [];
function setPolyMode(on) {
  polyMode = on; poly = [];
  $("btnPoly").classList.toggle("on", on);
  $("fixHint").textContent = t(on ? "polyHint" : tapSel?.isReady(photo?.rgba) ? "fixHintSmart" : "fixHint");
  if (photo) drawOverlay();
}
$("btnPoly").onclick = () => setPolyMode(!polyMode);
function polyTap(x, y) {
  const s = photo.w / paint.getBoundingClientRect().width;
  if (poly.length >= 3 && Math.hypot(x - poly[0][0], y - poly[0][1]) < 18 * s) {
    photo.undo.push(photo.labels.slice());
    if (photo.undo.length > 12) photo.undo.shift();
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(photo.w - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(photo.h - 1, Math.ceil(Math.max(...ys)));
    for (let yy = y0; yy <= y1; yy++) {
      // crossings of this row with the outline -> spans inside it
      const cx = [];
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], py = yy + 0.5;
        if ((ay <= py) !== (by <= py)) cx.push(ax + ((py - ay) / (by - ay)) * (bx - ax));
      }
      cx.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cx.length; k += 2)
        for (let xx = Math.max(x0, Math.ceil(cx[k] - 0.5)); xx <= Math.min(x1, Math.floor(cx[k + 1] - 0.5)); xx++) photo.labels[yy * photo.w + xx] = brush;
    }
    poly = [];
    drawOverlay();
    refreshPhotoGeometry(true);
    return;
  }
  poly.push([x, y]);
  drawOverlay();
}
function paintAt(e) {
  const r = paint.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * photo.w, y = ((e.clientY - r.top) / r.height) * photo.h;
  const rad = (+$("brushRange").value / r.width) * photo.w;
  const x0 = Math.max(0, Math.floor(x - rad)), x1 = Math.min(photo.w - 1, Math.ceil(x + rad));
  const y0 = Math.max(0, Math.floor(y - rad)), y1 = Math.min(photo.h - 1, Math.ceil(y + rad));
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
    if ((xx - x) ** 2 + (yy - y) ** 2 <= rad * rad) photo.labels[yy * photo.w + xx] = brush;
  }
  drawOverlay();
}
// a tap selects a whole area the way a magic wand does: it spreads over pixels of like colour and stops at
// edges, so one tap takes a wardrobe door or a rug; a drag paints by hand
function edgeMap() {
  const { w, h, rgba } = photo, n = w * h, g = new Float32Array(n), e = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
    const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
    e[i] = Math.hypot(gx, gy) / 4;
  }
  return e;
}
function wandSelect(x0, y0, step = 7, edge = 9, far = 46) {
  const { w, h, rgba } = photo;
  photo.edge ||= edgeMap();
  const E = photo.edge, sel = new Uint8Array(w * h), q = new Int32Array(w * h);
  const s = Math.min(h - 1, Math.max(0, y0 | 0)) * w + Math.min(w - 1, Math.max(0, x0 | 0));
  const c0 = [rgba[s * 4], rgba[s * 4 + 1], rgba[s * 4 + 2]];
  let n = 0;
  q[n++] = s; sel[s] = 1;
  for (let k = 0; k < n; k++) {
    const i = q[k], x = i % w;
    for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) {
      if (j < 0 || j >= w * h || sel[j]) continue;
      const dl = Math.abs(rgba[j * 4] - rgba[i * 4]) + Math.abs(rgba[j * 4 + 1] - rgba[i * 4 + 1]) + Math.abs(rgba[j * 4 + 2] - rgba[i * 4 + 2]);
      const df = Math.abs(rgba[j * 4] - c0[0]) + Math.abs(rgba[j * 4 + 1] - c0[1]) + Math.abs(rgba[j * 4 + 2] - c0[2]);
      if (dl > step || df > far || E[j] > edge) { sel[j] = 2; continue; } // edge pixel: taken, not spread from
      sel[j] = 1; q[n++] = j;
    }
  }
  // leaked over most of the photo: try again, stricter
  if (n > w * h * 0.45 && edge > 4) return wandSelect(x0, y0, step * 0.7, edge * 0.7, far * 0.7);
  return sel;
}
let downAt = null;
function photoXY(e) {
  const r = paint.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * photo.w, ((e.clientY - r.top) / r.height) * photo.h];
}
paint.addEventListener("pointerdown", (e) => {
  if (polyMode) { const [x, y] = photoXY(e); polyTap(x, y); return; }
  paint.setPointerCapture(e.pointerId);
  photo.undo.push(photo.labels.slice());
  if (photo.undo.length > 12) photo.undo.shift();
  downAt = [e.clientX, e.clientY, e];
});
paint.addEventListener("pointermove", (e) => {
  if (!downAt) return;
  if (!painting && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) { painting = true; paintAt(downAt[2]); }
  if (painting) paintAt(e);
});
const endPaint = async (e) => {
  if (!downAt) return;
  const tap = !painting && e.type === "pointerup";
  downAt = null; painting = false;
  if (tap) {
    const [x, y] = photoXY(e), p = photo, b = brush;
    let sel = null;
    if (tapSel?.isReady(p.rgba)) sel = await tapSel.selectAt(x, y).catch(() => null);
    if (photo !== p) return;
    sel ||= wandSelect(x, y);
    for (let i = 0; i < sel.length; i++) if (sel[i]) p.labels[i] = b;
    drawOverlay();
  }
  refreshPhotoGeometry(true);
};
paint.addEventListener("pointerup", endPaint);
paint.addEventListener("pointercancel", endPaint);

// ---- add a tile from a photo
let pendingTileImg = null;
const SIZES = [[300, 300], [600, 600], [800, 800], [600, 1200], [750, 1500], [900, 1800], [300, 600], [300, 75], [100, 100]];
function fillSelect(sel, items) {
  sel.innerHTML = items.map(([v, label]) => `<option value="${v}">${label}</option>`).join("");
}
function openTileModal(img) {
  pendingTileImg = img;
  fillSelect($("tileSize"), SIZES.map((s) => [s.join("x"), `${s[0]} × ${s[1]}`]));
  $("tileSize").value = "600x600";
  fillSelect($("tileUse"), [["floor", t("floor")], ["wall", t("wall")], ["both", t("useBoth")]]);
  $("tileUse").value = activeSurface;
  fillSelect($("tileFinish"), Object.entries(FINISH).map(([k, v]) => [k, v[lang]]));
  $("tileFinish").value = "satin";
  fillSelect($("tileLayout"), Object.entries(LAYOUT).map(([k, v]) => [k, v[lang]]));
  fillSelect($("tileGrout"), [["#d9d4ca", t("groutLight")], ["#3a3631", t("groutDark")]]);
  $("tileName").value = "";
  drawTilePreview();
  $("tileModal").hidden = false;
}
function drawTilePreview() {
  const size = $("tileSize").value.split("x").map(Number);
  const crop = cropToTile(pendingTileImg, size, 220);
  const pc = $("tilePreview"), ctx = pc.getContext("2d");
  ctx.fillStyle = "#1d1a15"; ctx.fillRect(0, 0, 220, 220);
  const s = Math.min(200 / crop.width, 200 / crop.height);
  ctx.drawImage(crop, (220 - crop.width * s) / 2, (220 - crop.height * s) / 2, crop.width * s, crop.height * s);
}
$("tileSize").onchange = drawTilePreview;
$("tileCancel").onclick = () => { $("tileModal").hidden = true; };
$("tileForm").onsubmit = (e) => {
  e.preventDefault();
  const size = $("tileSize").value.split("x").map(Number);
  const data = cropToTile(pendingTileImg, size, 640).toDataURL("image/jpeg", 0.86);
  const n = myTiles.length + 1;
  const stored = {
    id: `mine-${Date.now()}`, name: $("tileName").value.trim() || `${t("myTile")} ${n}`, size,
    surface: $("tileUse").value, finish: $("tileFinish").value, layout: $("tileLayout").value, grout: $("tileGrout").value, data,
  };
  const tile = fromStored(stored);
  myTiles.push(tile);
  saveMyTiles();
  $("tileModal").hidden = true;
  tile.img.onload = () => {
    const surf = stored.surface === "both" ? activeSurface : stored.surface;
    if (surf !== activeSurface) setSurface(surf);
    chooseTile(surf, tile.id);
  };
  if (tile.img.complete) tile.img.onload();
};

// ================================================================ panel
let activeSurface = "floor";
const swatchCache = new Map();
function setSurface(s) {
  activeSurface = s;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.surface === s));
  renderPanel();
}
document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => setSurface(b.dataset.surface)));

function specLine(tile) {
  if (!tile) return t("originalSub");
  const bits = [`${tile.size[0]} × ${tile.size[1]}`, FINISH[tile.finish]?.[lang], LAYOUT[tile.layout || "grid"]?.[lang]];
  if (tile.series) bits.push(L(tile.series));
  return bits.filter(Boolean).join(" · ");
}
function renderPanel() {
  const S = SURF[activeSurface];
  const cur = tileById(S.cur);
  $("pickedName").textContent = cur ? L(cur.name) : t("original");
  $("pickedSpec").textContent = activeSurface === "wall" && room && !room.hasWalls ? t("noWalls") : specLine(cur);
  const grid = $("tileGrid");
  grid.innerHTML = "";
  const card = (id, name, sub, swatchFn, cls = "") => {
    const b = document.createElement("button");
    b.className = `tcard ${cls}` + (id === S.cur ? " on" : "");
    b.innerHTML = `<span class="sw"></span><span class="nm"></span><span class="sp"></span>`;
    b.querySelector(".nm").textContent = name;
    b.querySelector(".sp").textContent = sub;
    swatchFn(b.querySelector(".sw"));
    grid.appendChild(b);
    return b;
  };
  // the room as it is
  card("original", t("original"), t("originalSub"), (el) => {
    el.classList.add("orig");
    if (room?.thumb) el.style.backgroundImage = `url(${room.thumb})`;
    el.style.backgroundPosition = activeSurface === "floor" ? "50% 95%" : "50% 30%";
    el.style.backgroundSize = "300% 300%";
  }).onclick = () => chooseTile(activeSurface, "original");
  for (const tile of allTiles()) {
    if (tile.surface !== "both" && tile.surface !== activeSurface) continue;
    const b = card(tile.id, L(tile.name), specLine(tile), (el) => {
      const key = tile.id;
      if (swatchCache.has(key)) el.style.backgroundImage = `url(${swatchCache.get(key)})`;
      else swatch(tile, 180).then((u) => { swatchCache.set(key, u); el.style.backgroundImage = `url(${u})`; }).catch(() => {});
    });
    b.onclick = () => chooseTile(activeSurface, tile.id);
    if (tile.mine) {
      const del = document.createElement("span");
      del.className = "del"; del.title = t("removeTile");
      del.innerHTML = `<svg><use href="#i-close"/></svg>`;
      del.onclick = (e) => {
        e.stopPropagation();
        myTiles = myTiles.filter((x) => x !== tile);
        saveMyTiles();
        for (const [s, S2] of Object.entries(SURF)) if (S2.cur === tile.id) chooseTile(s, "original");
        renderPanel();
      };
      b.appendChild(del);
    }
  }
  card("add", t("addTile"), t("addTileSub"), (el) => { el.classList.add("add"); el.innerHTML = `<svg><use href="#i-plus"/></svg>`; }, "addcard")
    .onclick = () => $("fileTile").click();
}

$("fileTile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) openTileModal(await fileImage(f));
};
$("fileRoom").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; onRoomFile(f); };

// compare: hold to see the room as photographed
const cmp = $("btnCompare");
const hold = (on) => (e) => { e.preventDefault(); U.uCompare.value = on ? 1 : 0; cmp.classList.toggle("held", on); };
cmp.addEventListener("pointerdown", hold(true));
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => cmp.addEventListener(ev, hold(false)));
$("btnAsk").onclick = () => toast(L(SHOP.contact), 4500);

// ================================================================ gallery & landing
function renderGallery() {
  const body = $("galleryBody");
  body.innerHTML = "";
  const rowFor = (title) => {
    const h = document.createElement("div");
    h.className = "group-title"; h.textContent = title;
    const row = document.createElement("div");
    row.className = "rooms-row";
    body.append(h, row);
    return row;
  };
  const mine = rowFor(t("myRoom"));
  const up = document.createElement("button");
  up.className = "rcard upload";
  up.innerHTML = `<div class="ph"><svg><use href="#i-camera"/></svg></div><div class="meta"><span class="nm"></span><span class="st"></span></div>`;
  up.querySelector(".nm").textContent = t("uploadRoom");
  up.querySelector(".st").textContent = t("uploadRoomSub");
  up.onclick = () => $("fileRoom").click();
  mine.appendChild(up);
  if (myRoom) {
    const b = roomCard(myRoom.thumb, L(myRoom.title), "", room === myRoom);
    b.onclick = () => { closeGallery(); if (room !== myRoom) setRoom(myRoom); };
    mine.appendChild(b);
  }
  for (const g of GROUPS) {
    const rooms = ROOMS.filter((r) => r.group === g.id);
    if (!rooms.length) continue;
    const row = rowFor(L(g.name));
    for (const r of rooms) {
      const b = roomCard(`panos/thumbs/${r.id}.jpg`, L(r.title), L(r.style), room?.def?.id === r.id);
      b.onclick = () => { closeGallery(); goTo(r.id); };
      row.appendChild(b);
    }
  }
}
function roomCard(img, name, style, on) {
  const b = document.createElement("button");
  b.className = "rcard" + (on ? " on" : "");
  b.innerHTML = `<div class="ph"></div><div class="meta"><span class="nm"></span><span class="st"></span></div>`;
  b.querySelector(".ph").style.backgroundImage = `url(${img})`;
  b.querySelector(".nm").textContent = name;
  b.querySelector(".st").textContent = style;
  return b;
}
function openGallery() { renderGallery(); $("gallery").hidden = false; }
function closeGallery() { $("gallery").hidden = true; }
$("btnRooms").onclick = openGallery;
$("galleryClose").onclick = closeGallery;
$("btnUpload").onclick = () => $("fileRoom").click();
function hideLanding() { $("landing").hidden = true; }
$("heroExplore").onclick = () => { hideLanding(); openGallery(); };
$("heroUpload").onclick = () => $("fileRoom").click();

// ================================================================ save image
$("btnSave").onclick = () => {
  renderer.render(scene, quadCam);
  const pr = renderer.getPixelRatio();
  let sx = 0, sy = 0, sw = canvas.width, sh = canvas.height;
  if (U.uMode.value === 1) { const r = photoRect(); sx = r.left * pr; sy = r.top * pr; sw = r.w * pr; sh = r.h * pr; }
  const out = document.createElement("canvas");
  out.width = Math.round(sw); out.height = Math.round(sh);
  const ctx = out.getContext("2d");
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
  // caption: shop + tiles shown
  const names = ["floor", "wall"].map((s) => tileById(SURF[s].cur)).filter(Boolean).map((x) => `${L(x.name)} ${x.size[0]}×${x.size[1]}`);
  const fs = Math.max(14, Math.round(out.width / 55));
  const pad = fs * 0.9;
  ctx.fillStyle = "rgba(14,13,11,0.55)";
  ctx.fillRect(0, out.height - fs * 2.6, out.width, fs * 2.6);
  ctx.fillStyle = "#ead7ab";
  ctx.font = `600 ${fs}px Georgia, "Songti SC", serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(SHOP.name, pad, out.height - fs * 1.3);
  ctx.fillStyle = "#f4efe6";
  ctx.font = `${Math.round(fs * 0.8)}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  const w0 = ctx.measureText(SHOP.name).width;
  ctx.fillText(names.join("  ·  ") || L(room.title), pad * 2 + w0 * 1.25, out.height - fs * 1.3);
  const url = out.toDataURL("image/jpeg", 0.9);
  $("saveImg").src = url;
  $("saveLink").href = url;
  $("saveModal").hidden = false;
};
$("saveClose").onclick = () => { $("saveModal").hidden = true; };

// ================================================================ input
const pointers = new Map();
let lastPinch = 0, moved = 0, lastInput = performance.now();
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
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch) zoomBy(lastPinch / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
    lastPinch = dist;
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved > 30) $("hint").classList.add("off");
  if (U.uMode.value === 0) {
    const k = view.fov / innerHeight;
    view.lon -= dx * k; view.lat += dy * k;
    view.vlon = -dx * k; view.vlat = dy * k;
  } else { pv.x += dx; pv.y += dy; clampPan(); }
  touchInput();
});
const release = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) lastPinch = 0;
  if (!pointers.size) canvas.classList.remove("dragging");
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.001), e.clientX, e.clientY); }, { passive: false });
function zoomBy(f, cx, cy) {
  touchInput();
  if (U.uMode.value === 0) { view.fov *= f; return; }
  const r = photoRect();
  const ns = Math.max(1, Math.min(5, pv.s / f)), k = ns / pv.s;
  // keep the point under the cursor still
  const ox = cx - (r.left + r.w / 2), oy = cy - (r.top + r.h / 2);
  pv.x -= ox * (k - 1); pv.y -= oy * (k - 1);
  pv.s = ns;
  clampPan();
}
function clampPan() {
  if (!photo) return;
  const a = photoArea(), base = Math.min(a.w / photo.w, a.h / photo.h);
  const mx = Math.max(0, (photo.w * base * pv.s - a.w) / 2), my = Math.max(0, (photo.h * base * pv.s - a.h) / 2);
  pv.x = Math.max(-mx, Math.min(mx, pv.x)); pv.y = Math.max(-my, Math.min(my, pv.y));
}
addEventListener("keydown", (e) => {
  if (U.uMode.value !== 0) return;
  const step = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[e.key];
  if (step) { view.lon += step[0]; view.lat += step[1]; touchInput(); }
});
function touchInput() { lastInput = performance.now(); }

// auto spin, gyroscope, full screen
let spin = true;
$("btnSpin").onclick = () => { spin = !spin; $("btnSpin").classList.toggle("on", spin); touchInput(); };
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
  if (e.alpha == null || U.uMode.value !== 0) return;
  const angle = (screen.orientation && screen.orientation.angle) || 0;
  const pitch = angle === 0 ? e.beta - 90 : angle === 90 ? -e.gamma - 90 : e.gamma - 90;
  const yaw = -e.alpha;
  if (!gyro.base) gyro.base = { yaw, lon: view.lon };
  view.lon = gyro.base.lon + (yaw - gyro.base.yaw);
  view.lat = Math.max(-85, Math.min(85, pitch < -90 ? pitch + 180 : pitch));
  touchInput();
}
$("btnFull").onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast(t("noFull")));
};

// ================================================================ little helpers
function tween(ms, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.max(0, Math.min(1, (now - t0) / ms));
      fn(k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
      k < 1 ? requestAnimationFrame(step) : res();
    };
    requestAnimationFrame(step);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let toastTimer;
function toast(msg, ms = 2400) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), ms);
}
function showHint() {
  const h = $("hint");
  if ($("landing") && !$("landing").hidden) return; // not over the welcome screen
  h.textContent = t(U.uMode.value === 0 ? "hint" : "hintPhoto");
  h.classList.remove("off");
  clearTimeout(showHint.timer);
  showHint.timer = setTimeout(() => h.classList.add("off"), 5000);
}
function showProgress(text, f) {
  $("progress").hidden = false;
  $("progressText").textContent = text;
  $("progressBar").style.width = `${Math.round(f * 100)}%`;
}
function hideProgress() { $("progress").hidden = true; }

// ================================================================ language
function applyLang() {
  applyStatic();
  $("btnLang").textContent = lang === "zh" ? "EN" : "中";
  $("shopName").textContent = SHOP.name;
  $("tagline").textContent = L(SHOP.tagline);
  if (room) $("roomTitle").textContent = L(room.title);
  renderPanel();
  if (!$("gallery").hidden) renderGallery();
}
$("btnLang").onclick = () => { setLang(lang === "zh" ? "en" : "zh"); applyLang(); };

// ================================================================ loop & boot
function frame(now) {
  if (U.uMode.value === 0) {
    if (!pointers.size && !gyro) {
      view.lon += view.vlon; view.lat += view.vlat;
      view.vlon *= 0.92; view.vlat *= 0.92;
      if (spin && !busy && now - lastInput > 6000) view.lon += 0.03;
    }
    applyView();
  } else applyPhotoView();
  stepTiles(now);
  renderer.render(scene, quadCam);
  requestAnimationFrame(frame);
}

loadMyTiles();
applyLang();
const hashId = location.hash.slice(1);
const first = ROOMS.some((r) => r.id === hashId) ? hashId : START;
loadDemoRoom(first)
  .then(() => {
    $("loader").classList.add("off");
    if (!ROOMS.some((r) => r.id === hashId)) $("landing").hidden = false;
    requestAnimationFrame(frame);
    // warm up: the default tiles are likely to be tried first
    ["calacatta", "portoro"].forEach((id) => sheetTexture(tileById(id)));
  })
  .catch((err) => { $("loader").lastElementChild.textContent = t("loadFail"); console.error(err); });

addEventListener("hashchange", () => { const id = location.hash.slice(1); if (ROOMS.some((r) => r.id === id)) goTo(id); });

// for poking at things from the browser console
window.tileTour = { view, goTo, chooseTile, U, get room() { return room; }, get photo() { return photo; } };
