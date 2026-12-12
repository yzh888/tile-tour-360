// Finds floor, walls and ceiling in a photo the visitor uploads, in their own browser.
// The model (SegFormer-B2 trained on ADE20K, ~29 MB) is served from this site and only
// downloaded the first time someone uploads a photo; the browser caches it after that.
import {
  toPixelValues, groupProbs, labelsFromProbs, labelsByRegion, panoViewSpecs, renderPanoView, createPanoAccumulator,
  buildRoom, photoCamera,
} from "./analyze.js?v=21";

// served from this site (vendor/), not a CDN, so it also loads where jsDelivr is blocked or slow
const LIB = new URL("../vendor/transformers/transformers.min.js", import.meta.url).href;
const S = 512;
let ready = null;

function loadModel(onProgress) {
  if (!ready) {
    ready = (async () => {
      const T = await import(LIB);
      T.env.allowRemoteModels = false;
      T.env.backends.onnx.wasm.wasmPaths = new URL("../vendor/transformers/", import.meta.url).href;
      T.env.allowLocalModels = true;
      T.env.localModelPath = new URL("../models/", import.meta.url).href;
      const files = {};
      const model = await T.AutoModelForSemanticSegmentation.from_pretrained("segformer-b2-ade", {
        dtype: "q8",
        device: "wasm",
        progress_callback: (p) => {
          if (p.status === "progress" && p.total) {
            files[p.file] = [p.loaded, p.total];
            const [l, t] = Object.values(files).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
            onProgress?.("download", l / t);
          }
        },
      });
      return { model, Tensor: T.Tensor };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

async function infer(rgba) {
  const { model, Tensor } = await ready;
  const { logits } = await model({ pixel_values: new Tensor("float32", toPixelValues(rgba, S), [1, 3, S, S]) });
  const L = logits.dims[2];
  return { probs: groupProbs(logits.data, L), L };
}

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

// img: an <img> or canvas. Returns everything the viewer needs to show the room with new tiles.
export async function analyseUpload(img, onProgress, { hfov = null } = {}) {
  await loadModel(onProgress);
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
  const isPano = Math.abs(w0 / h0 - 2) < 0.04 && w0 >= 2000;

  // display copy (sharper) and analysis copy (smaller)
  const disp = fit(img, isPano ? 4096 : 2048);
  const aw = isPano ? 1024 : Math.round((w0 / Math.max(w0, h0)) * 1024);
  const ah = isPano ? 512 : Math.round((h0 / Math.max(w0, h0)) * 1024);
  const ana = draw(img, aw, ah);
  const rgba = ana.getContext("2d").getImageData(0, 0, aw, ah).data;

  let labels, cam;
  if (isPano) {
    const acc = createPanoAccumulator(aw, ah);
    const views = panoViewSpecs(false);
    for (let i = 0; i < views.length; i++) {
      onProgress?.("analyse", i / views.length);
      const view = renderPanoView(rgba, aw, ah, views[i], S);
      const { probs, L } = await infer(view);
      acc.add(views[i], probs, L, S);
      await nextFrame();
    }
    labels = acc.labels();
    cam = { type: "pano", w: aw, h: ah };
  } else {
    onProgress?.("analyse", 0.2);
    const sq = draw(img, S, S).getContext("2d").getImageData(0, 0, S, S).data;
    const { probs, L } = await infer(sq);
    onProgress?.("analyse", 0.5);
    await nextFrame();
    // a second look at the mirror image, averaged in: steadier edges, fewer odd patches
    const fl = new Uint8ClampedArray(sq.length);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const a = (y * S + x) * 4, b = (y * S + S - 1 - x) * 4;
      fl[a] = sq[b]; fl[a + 1] = sq[b + 1]; fl[a + 2] = sq[b + 2]; fl[a + 3] = 255;
    }
    const f2 = await infer(fl);
    for (let g = 0; g < 4; g++) for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) {
      const i = g * L * L + y * L + x;
      probs[i] = (probs[i] + f2.probs[g * L * L + y * L + L - 1 - x]) / 2;
    }
    onProgress?.("analyse", 0.7);
    await nextFrame();
    labels = labelsByRegion(probs, L, rgba, aw, ah);
    cam = photoCamera(aw, ah, { pitch: -10 });
  }
  const room = buildRoom(labels, rgba, aw, ah, cam, { camH: isPano ? 1.6 : 1.45, autoPitch: !isPano, hfov });
  onProgress?.("analyse", 1);
  return { isPano, display: disp, analysis: ana, rgba, w: aw, h: ah, cam: room.cam || cam, room };
}

function draw(img, w, h) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return cv;
}
function fit(img, max) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const s = Math.min(1, max / Math.max(w, h));
  return draw(img, Math.round(w * s), Math.round(h * s));
}

export const modelReady = () => !!ready;
