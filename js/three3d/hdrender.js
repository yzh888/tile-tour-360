// "HD render": the same scene path traced in the browser (three-gpu-pathtracer, MIT), so light
// really bounces around the room, polished tiles and mirrors reflect exactly, and shadows are soft.
// Materials and lights that only make sense for the real-time view are swapped while it runs.
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { M } from "./fixtures.js?v=19";

const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || innerWidth < 760;

export class HDRender {
  constructor(viewer) {
    this.v = viewer;
    this.active = false;
    this.target = mobile ? 96 : 256; // samples per pixel
    this.swaps = [];
    this.extra = [];
    this.parts = new WeakMap();
  }

  async start() {
    const v = this.v;
    if (!this.pt) {
      const { WebGLPathTracer, DenoiseMaterial } = await import("three-gpu-pathtracer");
      const pt = (this.pt = new WebGLPathTracer(v.renderer));
      pt.bounces = 3;
      pt.transmissiveBounces = 2;
      pt.filterGlossyFactor = 0.4;
      pt.minSamples = 2;
      pt.renderDelay = 0;
      pt.fadeDuration = 300;
      pt.tiles.set(2, 2); // a quarter of the image per frame keeps the page responsive
      pt.textureSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
      // trace at CSS-pixel resolution, not the screen's device pixels
      pt.renderScale = Math.min(1, (mobile ? 0.8 : 1) / v.renderer.getPixelRatio());
      // the stratified blue-noise sampler leaves ~15% of pixels black with this three.js; plain PCG random is fine
      pt._pathTracer.material.setDefine("RANDOM_TYPE", 0);
      // until the first samples arrive, keep showing the real-time image
      pt.rasterizeSceneCallback = () => v.present(v.shown);
      // edge-preserving denoise on the way to the screen: strong while few samples are in, light at the end
      this.dn = new FullScreenQuad(new DenoiseMaterial({ map: null, blending: THREE.NoBlending, transparent: false }));
      pt.renderToCanvasCallback = (target, renderer) => {
        const m = this.dn.material, f = Math.min(1, pt.samples / this.target);
        m.map = target.texture;
        m.sigma = 5 - 3 * f;
        m.threshold = 0.06 - 0.04 * f;
        m.kSigma = 1;
        const ac = renderer.autoClear;
        renderer.autoClear = false;
        this.dn.render(renderer);
        renderer.autoClear = ac;
      };
    }
    // the sky's light needs real HDR values (the window photo is only 8-bit)
    if (!this.sky) {
      const loader = new HDRLoader();
      loader.setDataType(THREE.FloatType);
      this.sky = await loader.loadAsync("env/park_1k.hdr");
      this.sky.mapping = THREE.EquirectangularReflectionMapping;
    }
    this.swapIn();
    v.camera.clearViewOffset();
    v.camera.updateMatrixWorld();
    v.scene.updateMatrixWorld(true);
    try {
      this.pt.setScene(v.scene, v.camera);
    } catch (e) {
      this.swapOut();
      throw e;
    }
    this.active = true;
  }

  step() {
    this.pt.pausePathTracing = this.pt.samples >= this.target;
    this.pt.renderSample();
    return Math.min(1, this.pt.samples / this.target);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.swapOut();
    this.pt.reset();
  }

  // ---------------------------------------------------------------- swaps
  set(obj, key, value) {
    this.swaps.push([obj, key, obj[key]]);
    obj[key] = value;
  }
  swapIn() {
    const v = this.v, s = v.scene;
    // tile faces: one roughness for the finish (the joint roughness map is a real-time trick)
    for (const mat of [v.floorMat, v.wallMat]) {
      this.set(mat, "roughness", mat.userData.faceRough ?? 0.5);
      this.set(mat, "roughnessMap", null);
      this.set(mat, "bumpMap", null);
    }
    // light from the sky through the windows, not the studio environment
    this.set(s, "environment", this.sky);
    this.set(s, "environmentIntensity", v.def.sun === false ? 0.6 : 1.4);
    this.set(s, "backgroundIntensity", 1.4);
    // bounced light makes the room much brighter than the real-time view
    this.set(v.renderer, "toneMappingExposure", v.renderer.toneMappingExposure * (v.def.sun === false ? 0.85 : 0.55));
    // mirrors become real mirrors; ceiling lights become glowing discs
    this.mirrorMat ||= new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.02 });
    this.glowMat ||= new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff1d8, emissiveIntensity: 2 });
    // the LED strip glows on its own; brighter makes the whole picture noisy (it is too small to aim rays at)
    this.stripMat ||= new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffd6a0, emissiveIntensity: 15 });
    // the path tracer (0.0.24) numbers materials per mesh, so a mesh with several materials
    // (the walls: face, edges, back) shifts every material after it; split those meshes up
    const multi = [];
    s.traverseVisible((o) => { if (o.isMesh && Array.isArray(o.material)) multi.push(o); });
    multi.forEach((o) => this.split(o));
    s.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      if (o.isReflector || o.material?.isShaderMaterial) this.set(o, "material", this.mirrorMat);
      else if (o.material === M.light) this.set(o, "material", this.glowMat);
      else if (o.material === M.strip) this.set(o, "material", this.stripMat);
      else if (o.userData.fakeGlow) this.set(o, "visible", false);
      // the window panes are nearly invisible anyway, and would block the sun and sky
      else if (o.material === M.windowGlass) this.set(o, "visible", false);
    });
    // a soft ceiling panel instead of the point fill light
    const { w, d, h } = v.size;
    this.set(v.fill, "visible", false);
    const panel = (this.panel ||= new THREE.RectAreaLight(0xffe7c8, 1, 1, 1));
    panel.width = w * 0.5; panel.height = d * 0.5;
    panel.intensity = v.def.sun === false ? 14 : 5;
    panel.position.set(w / 2, h - 0.01, d / 2);
    panel.lookAt(w / 2, 0, d / 2);
    s.add(panel);
  }
  split(o) {
    const g = o.geometry;
    let parts = this.parts.get(g);
    if (!parts) {
      parts = [];
      const n = g.index ? g.index.count : g.attributes.position.count;
      for (const gr of g.groups) {
        const end = Math.min(gr.start + gr.count, n);
        if (end <= gr.start) continue;
        const sub = new THREE.BufferGeometry();
        for (const k in g.attributes) sub.setAttribute(k, g.attributes[k]);
        const idx = new Uint32Array(end - gr.start);
        for (let i = gr.start; i < end; i++) idx[i - gr.start] = g.index ? g.index.getX(i) : i;
        sub.setIndex(new THREE.BufferAttribute(idx, 1));
        parts.push({ mesh: new THREE.Mesh(sub), mi: gr.materialIndex });
      }
      this.parts.set(g, parts);
    }
    for (const { mesh, mi } of parts) {
      mesh.material = o.material[mi];
      mesh.position.copy(o.position);
      mesh.quaternion.copy(o.quaternion);
      mesh.scale.copy(o.scale);
      o.parent.add(mesh);
      this.extra.push(mesh);
    }
    this.set(o, "visible", false);
  }
  swapOut() {
    for (const m of this.extra) m.removeFromParent();
    this.extra = [];
    for (let i = this.swaps.length - 1; i >= 0; i--) {
      const [obj, key, val] = this.swaps[i];
      obj[key] = val;
    }
    this.swaps = [];
    this.v.scene.remove(this.panel);
    this.v.floorMat.needsUpdate = this.v.wallMat.needsUpdate = true;
  }
}
