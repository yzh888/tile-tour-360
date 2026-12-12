import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { buildRoom } from "./room.js?v=25";
import { HDRender } from "./hdrender.js?v=25";
import { M } from "./fixtures.js?v=25";
import { buildSheet } from "../tilesheet.js?v=25";

const DEG = Math.PI / 180;
const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || innerWidth < 760;

// how a tile finish looks: roughness of the tile face, and how mirror-like the floor reflection is
export const FINISH_PBR = {
  polished: { rough: 0.05, refl: 0.9 },
  glossy: { rough: 0.1, refl: 0.7 },
  satin: { rough: 0.32, refl: 0.35 },
  matte: { rough: 0.72, refl: 0.0 },
};

// MODEL_FIX: Poly Haven models are real size; these turn them so their front faces +z
export const MODEL_FIX = { modern_ceiling_lamp_01: { hang: true }, pachira_aquatica_01: { center: true } };

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 80);
    this.mode = "walk";
    this.view = { yaw: 0, pitch: -8, fov: 70, vy: 0, vp: 0 };
    this.models = new Map();
    this.gltf = new GLTFLoader();
    this.sheets = new Map();
    this.compare = false;

    // composer: render -> ambient occlusion -> tone mapping
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
    this.ao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 1.5, scale: 1.0, samples: mobile ? 12 : 16 });
    this.ao.blendIntensity = 0.9;
    // keep see-through things (glass, the cove's glow) out of the occlusion depth pass
    this.ao._overrideVisibility = function () {
      const cache = this._visibilityCache;
      this.scene.traverse((o) => {
        if (!o.visible) return;
        const m = o.material;
        if (o.isPoints || o.isLine || o.userData.fakeGlow || (m && !Array.isArray(m) && m.transparent && !m.depthWrite)) {
          o.visible = false;
          cache.push(o);
        }
      });
    };
    this.composer.addPass(this.ao);
    this.composer.addPass(new OutputPass());
    this.composer.renderToScreen = false;
    // while the view moves: a lighter pipeline (no AO) whose resolution follows the frame rate, so dragging
    // stays smooth on slow phones and laptops; full resolution comes back as soon as the view stops
    const rtM = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 });
    this.motion = new EffectComposer(r, rtM);
    this.motion.addPass(new RenderPass(this.scene, this.camera));
    this.motion.addPass(new OutputPass());
    this.motion.renderToScreen = false;
    this.motionScale = mobile ? 0.75 : 1;
    this.motionTimes = [];
    this.movedAt = 0;

    // progressive refinement: while the view moves, one quick frame (no AO); once it stops,
    // jittered frames (with AO) are averaged for anti-aliasing and a clean image, then rendering stops
    this.accA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.accB = this.accA.clone();
    const vs = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
    this.blendQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tCur: { value: null }, tPrev: { value: null }, uW: { value: 1 } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: "uniform sampler2D tCur, tPrev; uniform float uW; varying vec2 vUv; void main() { gl_FragColor = mix(texture2D(tPrev, vUv), texture2D(tCur, vUv), uW); }",
    }));
    this.copyQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { t: { value: null } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: "uniform sampler2D t; varying vec2 vUv; void main() { gl_FragColor = texture2D(t, vUv); }",
    }));
    this.frames = 0;
    this.maxFrames = mobile ? 12 : 24;
    this.lastCam = new THREE.Matrix4();
    this.lastProj = new THREE.Matrix4();
    r.shadowMap.autoUpdate = false; // the scene is static: shadows are drawn again only when it changes
    THREE.DefaultLoadingManager.onProgress = () => { if (!this.hd?.active) this.invalidate(true); };

    // sun
    this.sun = new THREE.DirectionalLight(0xfff1dd, 7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(mobile ? 2048 : 4096, mobile ? 2048 : 4096);
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    // soft warm fill from the ceiling lights
    this.fill = new THREE.PointLight(0xffe2bf, 6, 0, 1.6);
    this.scene.add(this.fill);

    // floor reflection target (mipmapped so rougher tiles get a blurrier reflection)
    const rs = mobile ? 0.35 : 0.5;
    this.reflRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.reflScale = rs;
    this.reflCam = new THREE.PerspectiveCamera();
    this.reflMatrix = new THREE.Matrix4();

    this.floorMat = this.makeTileMaterial(true);
    this.wallMat = this.makeTileMaterial(false);
    // the room shell's own paint and ceiling, so baked light can go on them without touching furniture
    this.paintShell = M.paint.clone();
    this.ceilShell = M.ceiling.clone();
    this.bakes = new Map();

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 80 * DEG;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 16;
    this.bindWalk();

    addEventListener("resize", () => this.resize());
    this.resize();
    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
  }

  // interior light comes from a neutral studio room (the park HDR tinted the ceiling green);
  // the park photo is only the view out of the windows
  async loadEnvironment(bgUrl) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    pmrem.dispose();
    const bg = await new THREE.TextureLoader().loadAsync(bgUrl);
    bg.mapping = THREE.EquirectangularReflectionMapping;
    bg.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.bgTex = bg;
    this.scene.backgroundIntensity = 1.5;
  }

  // ---------------------------------------------------------------- materials
  makeTileMaterial(isFloor) {
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, bumpScale: 1.2 });
    mat.userData.refl = { value: 0 };
    mat.customProgramCacheKey = () => (isFloor ? "tile-floor" : "tile-wall");
    if (isFloor) {
      const u = { tRefl: { value: this.reflRT.texture }, uRefl: mat.userData.refl, uLod: { value: 1 }, uReflM: { value: this.reflMatrix }, tRelief: { value: null } };
      mat.userData.u = u;
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nuniform mat4 uReflM;\nvarying vec4 vReflUv;")
          .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvReflUv = uReflM * modelMatrix * vec4(transformed, 1.0);");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D tRefl; uniform sampler2D tRelief; uniform float uRefl; uniform float uLod;\nvarying vec4 vReflUv;")
          .replace("#include <opaque_fragment>", `
            if (uRefl > 0.001) {
              vec2 ruv = vReflUv.xy / vReflUv.w;
              vec3 rc = textureLod(tRefl, ruv, uLod).rgb;
              float face = texture2D(tRelief, vMapUv).r;
              float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
              float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
              float k = min(0.92, uRefl * (0.1 + 0.9 * F)) * smoothstep(0.55, 0.95, face);
              outgoingLight = outgoingLight * (1.0 - k) + rc * k;
            }
            #include <opaque_fragment>`);
      };
    }
    return mat;
  }

  async tileTextures(tile) {
    const key = tile.id;
    if (!this.sheets.has(key)) {
      const p = buildSheet(tile, 7, { maxPx: mobile ? 2048 : 4096, relief: true, flat: true }).then(({ canvas, size, relief }) => {
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        const rel = new THREE.CanvasTexture(relief);
        for (const t of [map, rel]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); }
        return { map, rel, size };
      });
      this.sheets.set(key, p);
      p.catch(() => this.sheets.delete(key));
    }
    return this.sheets.get(key);
  }

  // tile = catalogue entry, or null for the room's untiled finish
  async setTile(surface, tile) {
    const mat = surface === "floor" ? this.floorMat : this.wallMat;
    this.current = this.current || {};
    this.current[surface] = tile;
    if (!tile) { this.applyPlain(surface); return; }
    const { map, rel, size } = await this.tileTextures(tile);
    if (this.current[surface] !== tile) return;
    const pbr = FINISH_PBR[tile.finish] || FINISH_PBR.satin;
    const rot = surface === "floor" && tile.layout === "diagonal" ? 45 * DEG : 0;
    for (const t of [map, rel]) {
      t.repeat.set(1 / size[0], 1 / size[1]);
      t.rotation = rot;
      t.center.set(0, 0);
    }
    mat.map = map;
    mat.bumpMap = rel;
    mat.roughnessMap = rel;
    // relief is white on the tile face: roughness map g = 1 there, so scale it to the finish; joints stay rough
    mat.roughness = 1;
    mat.userData.faceRough = pbr.rough;
    mat.color.setScalar(1);
    mat.clearcoat = 0;
    this.patchRoughness(mat, pbr.rough);
    mat.userData.envBase = surface === "floor" ? 0.35 : 1;
    mat.envMapIntensity = mat.userData.envBase * (this.bakeOn ? (this.bakeEnv ?? 0.35) : 1);
    mat.userData.refl.value = surface === "floor" ? pbr.refl : 0;
    if (mat.userData.u) { mat.userData.u.tRelief.value = rel; mat.userData.u.uLod.value = 0.6 + pbr.rough * 14; }
    mat.needsUpdate = true;
    this.invalidate();
    if (surface === "wall") this.setWallsTiled(true);
    else this.floorMesh && (this.floorMesh.material = mat);
  }
  // roughness from the relief map: face -> finish roughness, joint -> 0.9
  patchRoughness(mat, faceRough) {
    mat.userData.faceRoughU = mat.userData.faceRoughU || { value: faceRough };
    mat.userData.faceRoughU.value = faceRough;
    const prev = mat.onBeforeCompile;
    if (mat.userData.roughPatched) return;
    mat.userData.roughPatched = true;
    mat.onBeforeCompile = (sh, r) => {
      prev && prev.call(mat, sh, r);
      sh.uniforms.uFaceRough = mat.userData.faceRoughU;
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uFaceRough;")
        .replace("#include <roughnessmap_fragment>", `
          float roughnessFactor = roughness;
          #ifdef USE_ROUGHNESSMAP
            float rf = texture2D(roughnessMap, vRoughnessMapUv).g;
            roughnessFactor = mix(0.9, uFaceRough, smoothstep(0.5, 0.95, rf));
          #endif`);
    };
  }
  applyPlain(surface) {
    this.invalidate();
    if (surface === "wall") this.setWallsTiled(false);
    else if (this.floorMesh) {
      if (!this.plainFloor) { this.plainFloor = new THREE.MeshStandardMaterial({ color: 0xa7a39c, roughness: 0.85 }); this.setBakedLight(this.bakeOn); }
      this.floorMesh.material = this.plainFloor;
    }
  }
  setWallsTiled(on) {
    if (!this.room) return;
    this.wallsOn = on;
    for (const [key, m] of Object.entries(this.room.wallMeshes)) m.material[0] = on && this.wallSel.has(key) ? this.wallMat : this.paintShell;
    for (const s of this.room.skirtings) s.visible = !(on && this.wallSel.has(s.userData.wall));
    this.invalidate(true);
  }
  // choose the tiled walls: keys from N, E, S, W
  setWallSel(keys) {
    this.wallSel = new Set(keys);
    this.setWallsTiled(this.wallsOn !== false);
  }
  // the wall under a screen point, if a wall is the first thing there
  wallAt(cx, cy) {
    if (!this.room) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), this.camera);
    const walls = Object.values(this.room.wallMeshes).filter((m) => m.visible);
    const hit = ray.intersectObjects([...walls, this.floorMesh, this.room.ceiling].filter(Boolean), false)[0];
    return hit && hit.object.userData.wall ? hit.object.userData.wall : null;
  }

  // ---------------------------------------------------------------- models
  // id may name parts: "pachira_aquatica_01#_b" keeps only the top-level nodes whose names end in "_b"
  // (some Poly Haven files hold several variants side by side)
  getModel(key) {
    if (!this.models.has(key)) {
      const [id, pick] = key.split("#");
      this.raw ||= new Map();
      if (!this.raw.has(id)) this.raw.set(id, this.gltf.loadAsync(`models3d/${id}/${id}.gltf`));
      this.models.set(key, this.raw.get(id).then((g) => {
        let s = g.scene;
        if (pick) {
          const ends = pick.split(",");
          s = s.clone(true);
          for (const c of [...s.children]) if (!ends.some((e) => c.name.endsWith(e))) s.remove(c);
        }
        const fix = MODEL_FIX[id] || {};
        if (fix.rot) s.rotation.y = fix.rot * DEG;
        const wrap = new THREE.Group();
        wrap.add(s);
        wrap.updateMatrixWorld(true);
        // sit on the floor (or hang from the ceiling), back against the wall, centred left-right
        const box = new THREE.Box3().setFromObject(wrap);
        s.position.x -= (box.min.x + box.max.x) / 2;
        s.position.z -= fix.center ? (box.min.z + box.max.z) / 2 : box.min.z;
        s.position.y -= fix.hang ? box.max.y : box.min.y;
        s.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        return wrap;
      }));
    }
    return this.models.get(key);
  }

  // ---------------------------------------------------------------- room
  async setRoom(def, size) {
    if (this.wallSelFor !== def.id) {
      this.wallSel = new Set(this.wallPreset?.[def.id] ?? (def.tileWalls === "all" ? ["N", "E", "S", "W"] : def.tileWalls || []));
      this.wallSelFor = def.id;
    }
    if (this.room) {
      this.scene.remove(this.room.root);
      this.room.root.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
      for (const m of this.mirrorObjs || []) m.dispose?.();
    }
    this.def = def;
    this.size = size;
    const room = buildRoom(def, size, { wallTileMat: this.wallMat, floorMat: this.floorMat, getModel: (id) => this.getModel(id) });
    this.room = room;
    this.floorMesh = room.floor;
    room.ceiling.material = this.ceilShell;
    for (const m of Object.values(room.wallMeshes)) if (m.material[0] === M.paint) m.material[0] = this.paintShell;
    this.scene.add(room.root);
    await this.loadBake(def, size, room);
    // mirrors are real reflections
    this.mirrorObjs = [];
    for (const { obj, w, h } of room.mirrors) {
      const mr = new Reflector(new THREE.PlaneGeometry(w, h), { textureWidth: 1024, textureHeight: 1024, color: 0xc8c8c8, clipBias: 0.003 });
      mr.position.set(0, 0, 0.026);
      obj.add(mr);
      this.mirrorObjs.push(mr);
    }
    const { w, d, h } = size;
    // sun through the main window
    this.sun.visible = def.sun !== false;
    const sw = def.sun || { wall: "N", yaw: 30, elev: 38 };
    const n = room.walls[sw.wall].N;
    const dir = new THREE.Vector3(n.x, 0, n.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), (sw.yaw || 0) * DEG);
    dir.y = -Math.tan((sw.elev || 38) * DEG);
    dir.normalize();
    const c = new THREE.Vector3(w / 2, 0, d / 2);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(dir, -12);
    const sc = this.sun.shadow.camera, R = Math.hypot(w, d) / 2 + 1;
    Object.assign(sc, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 30 });
    sc.updateProjectionMatrix();
    this.fill.position.set(w / 2, h * 0.55, d / 2);
    this.fill.intensity = def.fill ?? 5;
    this.renderer.toneMappingExposure = def.exposure ?? 1;
    // camera
    const v = def.view || {};
    this.eye = new THREE.Vector3((v.pos?.[0] ?? 0.2) * w, 1.55, (v.pos?.[1] ?? 0.8) * d);
    const look = new THREE.Vector3((v.look?.[0] ?? 0.6) * w, 1.1, (v.look?.[1] ?? 0.3) * d).sub(this.eye);
    this.view.yaw = Math.atan2(look.x, -look.z) / DEG;
    this.view.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z)) / DEG;
    this.view.fov = innerHeight > innerWidth ? 85 : 68;
    this.controls.target.set(w / 2, 0.6, d / 2);
    this.setMode(this.mode, true);
    this.invalidate(true);
    room.pending.forEach((p) => p.then(() => this.invalidate(true), () => {}));
    await Promise.allSettled(room.pending);
    // compile every shader now rather than on the first drag
    try { await this.renderer.compileAsync(this.scene, this.camera); } catch { /* older browsers */ }
    this.invalidate(true);
  }
  // ---------------------------------------------------------------- baked light
  // Daylight through the windows and its bounces, path traced offline for each room at its show size
  // (tools/bake.mjs): light falls off away from the windows and gathers in corners and under furniture,
  // as in a photo. A resized room keeps the live lighting, since the baked light no longer fits it.
  async loadBake(def, size, room) {
    const fits = def.size && ["w", "d", "h"].every((k) => Math.abs(size[k] - def.size[k]) < 0.005);
    let bake = null;
    if (fits && this.useBake !== false) {
      if (!this.bakes.has(def.id)) {
        this.bakes.set(def.id, (async () => {
          const info = await fetch(`lightmaps/${def.id}.json`).then((r) => (r.ok ? r.json() : null));
          if (!info) return null;
          const tex = await new THREE.TextureLoader().loadAsync(`lightmaps/${def.id}.png`);
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.channel = 1;
          return { info, tex };
        })().catch(() => null));
      }
      bake = await this.bakes.get(def.id);
    }
    if (this.room !== room) return;
    if (bake) {
      const { info } = bake, [AW, AH] = info.atlas, { w, d, h } = size;
      const put = (geo, region, fu, fv) => {
        const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2), r = info.regions[region];
        for (let i = 0; i < pos.count; i++) {
          uv[i * 2] = (r.x + fu(pos, i) * r.w) / AW;
          uv[i * 2 + 1] = (r.y + fv(pos, i) * r.h) / AH;
        }
        geo.setAttribute("uv1", new THREE.BufferAttribute(uv, 2));
      };
      put(room.floor.geometry, "F", (p, i) => p.getX(i) / w, (p, i) => p.getZ(i) / d);
      put(room.ceiling.geometry, "C", (p, i) => p.getX(i) / w, (p, i) => p.getZ(i) / d);
      for (const [k, m] of Object.entries(room.wallMeshes)) {
        const L = room.walls[k].L;
        put(m.geometry, k, (p, i) => p.getX(i) / L, (p, i) => p.getY(i) / h);
      }
      this.bake = bake;
    } else this.bake = null;
    this.setBakedLight(!!bake);
  }
  setBakedLight(on) {
    this.bakeOn = on;
    // the map holds irradiance / scale, in the same units as the live sun, so scale brings it back
    const b = this.bake, gain = on ? (this.bakeGain ?? 1) * b.info.scale : 0;
    // the baked map already holds most of the ceiling fill light, with its shadows
    if (this.def) this.fill.intensity = (this.def.fill ?? 5) * (on ? b.info.fillKeep ?? 1 : 1);
    for (const m of [this.floorMat, this.wallMat, this.plainFloor, this.paintShell, this.ceilShell]) {
      if (!m) continue;
      const tex = on ? b.tex : null;
      if (m.lightMap !== tex) { m.lightMap = tex; m.needsUpdate = true; }
      m.lightMapIntensity = gain;
      // the baked light stands in for most of the even studio light on these surfaces (reflections stay)
      m.userData.envBase ??= m.envMapIntensity;
      m.envMapIntensity = m.userData.envBase * (on ? (this.bakeEnv ?? 0.35) : 1);
    }
    this.invalidate(true);
  }
  invalidate(sceneChanged = false) {
    this.frames = 0;
    this.stopHD();
    if (sceneChanged) this.renderer.shadowMap.needsUpdate = true;
  }
  // re-build at a new size keeping the camera roughly where it was
  async resizeRoom(size) {
    const fx = this.eye.x / this.size.w, fz = this.eye.z / this.size.d, keep = { ...this.view };
    await this.setRoom(this.def, size);
    this.eye.set(fx * size.w, 1.55, fz * size.d);
    Object.assign(this.view, keep);
    this.setTile("floor", this.current?.floor || null);
    this.setTile("wall", this.current?.wall || null);
  }

  // ---------------------------------------------------------------- views
  setMode(mode, snap = false) {
    this.mode = mode;
    this.controls.enabled = mode === "doll";
    const { w, d, h } = this.size;
    if (mode === "doll") {
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      const c = new THREE.Vector3(w / 2, 0, d / 2);
      this.controls.target.copy(c);
      if (snap || !this.dollSet) this.camera.position.set(c.x + w * 0.6 + 2, h + Math.max(w, d) * 0.9 + 2, c.z + d * 0.9 + 2);
      this.dollSet = true;
      this.controls.update();
    }
    this.room.ceiling.visible = mode !== "doll";
    this.invalidate(true);
    if (this.bgTex) this.scene.background = mode === "doll" ? (this.dollBg ||= new THREE.Color(0x1b1915)) : this.bgTex;
  }
  bindWalk() {
    const el = this.canvas, ptr = new Map();
    let pinch = 0, moved = 0, downAt = 0;
    el.addEventListener("pointerdown", (e) => {
      if (this.mode !== "walk") return;
      el.setPointerCapture(e.pointerId);
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0; downAt = performance.now();
      this.view.vy = this.view.vp = 0;
      this.spin = 0;
      this.onInput?.();
    });
    el.addEventListener("pointermove", (e) => {
      const p = ptr.get(e.pointerId);
      if (!p || this.mode !== "walk") return;
      if (ptr.size === 2) {
        p.x = e.clientX; p.y = e.clientY;
        const [a, b] = [...ptr.values()], dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) this.view.fov = THREE.MathUtils.clamp(this.view.fov * (pinch / dd), 35, 100);
        pinch = dd;
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      const k = this.view.fov / innerHeight;
      this.view.yaw -= dx * k; this.view.pitch += dy * k;
      this.view.vy = -dx * k; this.view.vp = dy * k;
    });
    const up = (e) => {
      if (!ptr.has(e.pointerId)) return;
      ptr.delete(e.pointerId);
      if (ptr.size < 2) pinch = 0;
      // a tap (not a drag) on the floor walks there
      if (moved < 6 && performance.now() - downAt < 400) {
        const wall = this.onWallTap ? this.wallAt(e.clientX, e.clientY) : null;
        if (!(wall && this.onWallTap(wall)) && this.mode === "walk") this.walkTo(e.clientX, e.clientY);
      }
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => {
      if (this.mode !== "walk") return;
      e.preventDefault();
      this.view.fov = THREE.MathUtils.clamp(this.view.fov * Math.exp(e.deltaY * 0.001), 35, 100);
    }, { passive: false });
    addEventListener("keydown", (e) => {
      if (this.mode !== "walk" || !this.size) return;
      const f = { w: 1, ArrowUp: 1, s: -1, ArrowDown: -1 }[e.key];
      const sd = { a: -1, d: 1 }[e.key];
      if (!f && !sd && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.key === "ArrowLeft") this.view.yaw -= 5;
      if (e.key === "ArrowRight") this.view.yaw += 5;
      const y = this.view.yaw * DEG, step = 0.25;
      if (f) this.moveEye(this.eye.x + Math.sin(y) * step * f, this.eye.z - Math.cos(y) * step * f);
      if (sd) this.moveEye(this.eye.x + Math.cos(y) * step * sd, this.eye.z + Math.sin(y) * step * sd);
    });
  }
  moveEye(x, z, animate = false) {
    const m = 0.3, { w, d } = this.size;
    const tx = THREE.MathUtils.clamp(x, m, w - m), tz = THREE.MathUtils.clamp(z, m, d - m);
    if (!animate) { this.eye.x = tx; this.eye.z = tz; return; }
    const sx = this.eye.x, sz = this.eye.z, t0 = performance.now();
    this.walking = (now) => {
      const k = Math.min(1, (now - t0) / 700), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.eye.x = sx + (tx - sx) * e; this.eye.z = sz + (tz - sz) * e;
      if (k >= 1) this.walking = null;
    };
  }
  walkTo(cx, cy) {
    const ndc = new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObject(this.floorMesh, false)[0];
    if (!hit) return;
    const v = new THREE.Vector3(hit.point.x - this.eye.x, 0, hit.point.z - this.eye.z);
    const dist = v.length();
    if (dist < 0.3) return;
    // stop a little short, as you would in front of something
    v.multiplyScalar(Math.max(0, dist - 0.6) / dist);
    this.moveEye(this.eye.x + v.x, this.eye.z + v.z, true);
  }

  // ---------------------------------------------------------------- render
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.motion.setSize(Math.round(w * this.motionScale), Math.round(h * this.motionScale));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.accA.setSize(w * pr, h * pr);
    this.accB.setSize(w * pr, h * pr);
    this.invalidate();
    this.reflRT.setSize(Math.round(w * pr * this.reflScale), Math.round(h * pr * this.reflScale));
  }
  updateReflection() {
    const k = this.floorMat.userData.refl.value;
    if (!(k > 0) || this.floorMesh.material !== this.floorMat) return;
    const cam = this.camera, rc = this.reflCam;
    const P = new THREE.Vector3(0, 0.0005, 0), N = new THREE.Vector3(0, 1, 0);
    const cp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const view = P.clone().sub(cp);
    if (view.dot(N) > 0) return;
    view.reflect(N).negate().add(P);
    const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(cp);
    const target = P.clone().sub(look).reflect(N).negate().add(P);
    rc.position.copy(view);
    rc.up.set(0, 1, 0).applyMatrix4(rot).reflect(N);
    rc.lookAt(target);
    rc.far = cam.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(cam.projectionMatrix);
    this.reflMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.reflMatrix.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    // oblique near plane = the floor, so nothing below it shows up
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(N, P).applyMatrix4(rc.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = rc.projectionMatrix.elements, q = new THREE.Vector4();
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
    q.z = -1;
    q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - 0.0005; pm[14] = clip.w;
    this.floorMesh.visible = false;
    const r = this.renderer, prevRT = r.getRenderTarget(), prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.reflRT);
    r.clear();
    r.render(this.scene, rc);
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevShadow;
    this.floorMesh.visible = true;
  }
  applyCamera() {
    const v = this.view, cam = this.camera;
    if (this.faceDir) { // one face of a 720° panorama
      cam.position.copy(this.eye);
      cam.up.copy(this.faceDir.up);
      cam.lookAt(this.eye.clone().add(this.faceDir.dir));
      cam.up.set(0, 1, 0);
      return;
    }
    if (this.mode === "walk") {
      v.pitch = THREE.MathUtils.clamp(v.pitch, -80, 80);
      cam.position.copy(this.eye);
      const y = v.yaw * DEG, p = v.pitch * DEG;
      cam.lookAt(this.eye.x + Math.cos(p) * Math.sin(y), this.eye.y + Math.sin(p), this.eye.z - Math.cos(p) * Math.cos(y));
      if (cam.fov !== v.fov) { cam.fov = v.fov; cam.updateProjectionMatrix(); }
    } else {
      this.controls.update();
      // hide the walls between the camera and the room
      for (const [key, m] of Object.entries(this.room.wallMeshes)) {
        const W = this.room.walls[key];
        const toCam = cam.position.clone().sub(W.s);
        const hide = toCam.dot(W.N) < 0;
        m.visible = !hide;
        m.userData.extras.visible = !hide;
        for (const o of this.room.wallItems[key] || []) o.visible = !hide;
      }
    }
    if (this.mode === "walk") {
      for (const m of Object.values(this.room.wallMeshes)) { m.visible = true; m.userData.extras.visible = true; }
      for (const list of Object.values(this.room.wallItems)) for (const o of list) o.visible = true;
    }
  }
  // one frame; k = how many still frames came before it (0 = the view just moved)
  render(k = 0) {
    this.applyCamera();
    const cam = this.camera;
    const r = this.renderer, size = r.getDrawingBufferSize(new THREE.Vector2());
    if (k > 0) {
      // sub-pixel jitter (Halton 2, 3) so averaged frames anti-alias edges and grout lines
      const hal = (i, b) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; };
      cam.setViewOffset(size.x, size.y, hal(k, 2) - 0.5, hal(k, 3) - 0.5, size.x, size.y);
    }
    cam.updateMatrixWorld();
    this.ao.enabled = k > 0;
    const moving = k === 0;
    if (!moving || this.motionScale >= 1 || (this.reflTick = (this.reflTick || 0) + 1) % 2) this.updateReflection();
    const pipe = moving ? this.motion : this.composer;
    pipe.render();
    if (k > 0) cam.clearViewOffset();
    const cur = pipe.readBuffer.texture;
    if (k === 0) {
      // keep this frame: the composer's buffers are reused by the next one
      this.copyQuad.material.uniforms.t.value = cur;
      r.setRenderTarget(this.accA);
      this.copyQuad.render(r);
      this.present(this.accA.texture);
      this.shown = this.accA.texture;
      return;
    }
    // running average into the accumulation buffer
    const m = this.blendQuad.material;
    m.uniforms.tCur.value = cur;
    m.uniforms.tPrev.value = this.accA.texture;
    m.uniforms.uW.value = 1 / k;
    r.setRenderTarget(this.accB);
    this.blendQuad.render(r);
    [this.accA, this.accB] = [this.accB, this.accA];
    this.present(this.accA.texture);
    this.shown = this.accA.texture;
  }
  // frame times while moving -> resolution of the moving frames (55% .. 100%)
  adaptMotion(dt) {
    const T = this.motionTimes;
    T.push(dt);
    if (T.length < 10) return;
    const avg = T.reduce((a, b) => a + b, 0) / T.length;
    T.length = 0;
    let s = this.motionScale;
    if (avg > 26 && s > 0.55) s = Math.max(0.55, s - 0.15);
    else if (avg < 17.5 && s < 1) s = Math.min(1, s + 0.15);
    if (s !== this.motionScale) {
      this.motionScale = s;
      this.motion.setSize(Math.round(innerWidth * s), Math.round(innerHeight * s));
    }
  }
  present(tex) {
    const r = this.renderer;
    this.copyQuad.material.uniforms.t.value = tex;
    r.setRenderTarget(null);
    this.copyQuad.render(r);
  }
  loop(now) {
    if (this.paused) { requestAnimationFrame(this.loop); return; }
    if (this.walking) this.walking(now);
    if (this.mode === "walk") {
      if (this.spin) { // one slow turn for someone who opened a shared link
        this.view.yaw += this.spin;
        if ((this.spinLeft = (this.spinLeft ?? 360) - this.spin) <= 0) { this.spin = 0; this.spinLeft = null; }
      }
      if (this.gyro?.yaw != null) {
        // the phone's turn moves the view; dragging still adds to it
        if (this.gyro.last != null) this.view.yaw += this.gyro.yaw - this.gyro.last;
        this.gyro.last = this.gyro.yaw;
        this.view.pitch = this.gyro.pitch;
      }
      this.view.yaw += this.view.vy; this.view.pitch += this.view.vp;
      this.view.vy *= 0.9; this.view.vp *= 0.9;
      if (Math.abs(this.view.vy) + Math.abs(this.view.vp) < 1e-4) this.view.vy = this.view.vp = 0;
    }
    if (this.room) {
      this.applyCamera();
      this.camera.updateMatrixWorld();
      const cam = this.camera;
      if (!cam.matrixWorld.equals(this.lastCam) || !cam.projectionMatrix.equals(this.lastProj)) {
        this.frames = 0;
        this.lastCam.copy(cam.matrixWorld);
        this.lastProj.copy(cam.projectionMatrix);
        this.stopHD();
        if (now - this.movedAt < 100) this.adaptMotion(now - this.movedAt);
        this.movedAt = now;
      }
      if (this.hd?.active) {
        const f = this.hd.step();
        if (f !== this.hdLast) { this.hdLast = f; this.onHD?.(f); }
      } else if (this.frames === 0) this.render(this.frames++);
      // still: anti-aliased AO frames, but only once the view has rested a moment, so a slow frame
      // never lands in the middle of a drag
      else if (this.frames <= this.maxFrames && now - this.movedAt > 140) this.render(this.frames++);
    }
    requestAnimationFrame(this.loop);
  }
  // ---------------------------------------------------------------- HD (path traced)
  async startHD() {
    this.hd ||= new HDRender(this);
    this.hdLast = -1;
    this.applyCamera();
    this.lastCam.copy(this.camera.matrixWorld);
    this.lastProj.copy(this.camera.projectionMatrix);
    await this.hd.start();
  }
  stopHD() {
    if (!this.hd?.active) return;
    this.hd.stop();
    this.frames = 0;
    this.onHD?.(null);
  }
  start() { requestAnimationFrame(this.loop); }
  snapshot() {
    if (this.hd?.active) this.hd.step(); else this.present(this.shown);
    return this.canvas.toDataURL("image/jpeg", 0.92);
  }

  // ---------------------------------------------------------------- 720° panorama
  // Six square views from where you stand, each through the full pipeline (ambient occlusion, floor
  // reflection, anti-aliasing), stitched into a 2:1 equirectangular image whose centre is the current
  // view direction. The faces are a little wider than 90° so the seams have pixels on both sides.
  async panorama(face = mobile ? 768 : 1024, onProgress = () => {}) {
    this.stopHD();
    const r = this.renderer, cam = this.camera, keepMode = this.mode, keepPR = r.getPixelRatio();
    if (keepMode !== "walk") this.setMode("walk");
    this.applyCamera();
    this.paused = true;
    const FOV = 92, tanH = Math.tan((FOV / 2) * DEG);
    const faces = [
      { dir: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
      { dir: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0) },
      { dir: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, 1) },
      { dir: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, -1) },
      { dir: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) },
      { dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) },
    ];
    const grab = document.createElement("canvas");
    grab.width = grab.height = face;
    const gctx = grab.getContext("2d", { willReadFrequently: true });
    try {
      r.setPixelRatio(1);
      r.setSize(face, face, false);
      this.composer.setPixelRatio(1);
      this.composer.setSize(face, face);
      this.motion.setPixelRatio(1);
      this.motion.setSize(face, face);
      this.accA.setSize(face, face);
      this.accB.setSize(face, face);
      this.reflRT.setSize(Math.round(face * 0.6), Math.round(face * 0.6));
      cam.fov = FOV; cam.aspect = 1; cam.updateProjectionMatrix();
      r.shadowMap.needsUpdate = true;
      for (let i = 0; i < 6; i++) {
        this.faceDir = faces[i];
        for (let k = 0; k <= this.maxFrames; k++) this.render(k);
        gctx.drawImage(this.canvas, 0, 0); // same task as the last draw, so the buffer is still there
        const m = new THREE.Matrix4().copy(cam.matrixWorldInverse).elements;
        faces[i].rot = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]; // world -> camera rotation rows
        faces[i].px = gctx.getImageData(0, 0, face, face).data;
        onProgress((i + 1) / 12);
        await new Promise((res) => requestAnimationFrame(res));
      }
    } finally {
      this.faceDir = null;
      r.setPixelRatio(keepPR);
      this.composer.setPixelRatio(keepPR);
      this.motion.setPixelRatio(keepPR);
      this.resize();
      if (keepMode !== "walk") this.setMode(keepMode);
      this.paused = false;
      this.invalidate(true);
    }
    // stitch: each output pixel looks along a direction; take it from the face that direction falls in
    const W = face * 4, H = face * 2;
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const octx = out.getContext("2d");
    const img = octx.createImageData(W, H), o = img.data;
    const yaw0 = this.view.yaw * DEG, half = face / 2, sc = half / tanH;
    const sample = (px, u, v, j) => {
      const x = Math.min(face - 1.001, Math.max(0, u)), y = Math.min(face - 1.001, Math.max(0, v));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      const a = (y0 * face + x0) * 4, b = a + 4, c = a + face * 4, d = c + 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = px[a + ch] + (px[b + ch] - px[a + ch]) * fx, bot = px[c + ch] + (px[d + ch] - px[c + ch]) * fx;
        o[j + ch] = top + (bot - top) * fy;
      }
      o[j + 3] = 255;
    };
    for (let y = 0; y < H; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let x = 0; x < W; x++) {
        const lon = ((x + 0.5) / W) * 2 * Math.PI - Math.PI + yaw0;
        const dx = cl * Math.sin(lon), dy = sl, dz = -cl * Math.cos(lon);
        const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
        const f = faces[ax >= ay && ax >= az ? (dx > 0 ? 0 : 1) : ay >= az ? (dy > 0 ? 2 : 3) : dz > 0 ? 4 : 5];
        const R = f.rot;
        const cx = R[0] * dx + R[1] * dy + R[2] * dz, cy = R[3] * dx + R[4] * dy + R[5] * dz, cz = R[6] * dx + R[7] * dy + R[8] * dz;
        sample(f.px, half + (cx / -cz) * sc - 0.5, half - (cy / -cz) * sc - 0.5, (y * W + x) * 4);
      }
      if (y % 64 === 63) { onProgress(0.5 + (y / H) * 0.5); await new Promise((res) => setTimeout(res, 0)); }
    }
    octx.putImageData(img, 0, 0);
    onProgress(1);
    return out;
  }

  // ---------------------------------------------------------------- phone motion: look around by turning the phone
  async setGyro(on) {
    if (!on) {
      if (this.gyroFn) removeEventListener("deviceorientation", this.gyroFn);
      this.gyro = this.gyroFn = null;
      return true;
    }
    if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
      if ((await DeviceOrientationEvent.requestPermission()) !== "granted") throw new Error("denied");
    }
    const euler = new THREE.Euler(), q = new THREE.Quaternion(), q0 = new THREE.Quaternion(), zee = new THREE.Vector3(0, 0, 1);
    const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), f = new THREE.Vector3();
    this.gyro = { yaw: null, pitch: 0, last: null };
    this.gyroFn = (e) => {
      if (e.alpha == null || !this.gyro) return;
      const orient = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * DEG;
      euler.set(e.beta * DEG, e.alpha * DEG, -e.gamma * DEG, "YXZ");
      q.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -orient));
      f.set(0, 0, -1).applyQuaternion(q);
      this.gyro.yaw = Math.atan2(f.x, -f.z) / DEG;
      this.gyro.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)) / DEG, -80, 80);
      this.spin = 0;
    };
    addEventListener("deviceorientation", this.gyroFn);
    return true;
  }
}
