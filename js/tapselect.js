// One tap selects a whole surface (a wall, a wardrobe front, a rug) with SlimSAM, a pruned Segment Anything
// model (Apache-2.0, about 14 MB), running in the visitor's browser like the rest of photo mode. It is only
// downloaded the first time someone opens "fix by hand"; the photo never leaves the device.
const LIB = new URL("../vendor/transformers/transformers.min.js", import.meta.url).href;
let ready = null, current = null;

function load() {
  if (!ready) {
    ready = (async () => {
      const T = await import(LIB);
      T.env.allowRemoteModels = false;
      T.env.allowLocalModels = true;
      T.env.localModelPath = new URL("../models/", import.meta.url).href;
      T.env.backends.onnx.wasm.wasmPaths = new URL("../vendor/transformers/", import.meta.url).href;
      const [model, processor] = await Promise.all([
        T.SamModel.from_pretrained("slimsam-77", { dtype: "q8", device: "wasm" }),
        T.AutoProcessor.from_pretrained("slimsam-77"),
      ]);
      return { T, model, processor };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

// Looks at the photo once (the slow part, a few seconds on a phone); taps after that take a fraction of a second.
// rgba: the photo's pixels at w x h. Resolves true when taps can use it.
export function prepare(rgba, w, h) {
  if (current?.rgba === rgba) return current.done;
  const job = { rgba, w, h, emb: null };
  job.done = (async () => {
    const { T, model, processor } = await load();
    const inputs = await processor(new T.RawImage(new Uint8ClampedArray(rgba), w, h, 4));
    job.emb = await model.get_image_embeddings(inputs);
    job.inputs = inputs;
    return true;
  })().catch((e) => { console.warn("tap select unavailable", e); return false; });
  current = job;
  return job.done;
}

export const isReady = (rgba) => !!(current && current.rgba === rgba && current.emb);

// The surface under (x, y) in photo pixels, as a w*h Uint8Array of 0/1, or null if not ready.
// SAM proposes three nested areas; the one it is surest of wins, and the largest of those it is nearly as
// sure of, so a tap on a wall takes the whole wall rather than one patch of it.
export async function selectAt(x, y) {
  const job = current;
  if (!job?.emb) return null;
  const { T, model, processor } = await ready;
  const [[rh, rw]] = job.inputs.reshaped_input_sizes, [[oh, ow]] = job.inputs.original_sizes;
  const pts = new T.Tensor("float32", [x * (rw / ow), y * (rh / oh)], [1, 1, 1, 2]);
  const lbl = new T.Tensor("int64", [1n], [1, 1, 1]);
  const { pred_masks, iou_scores } = await model({ ...job.emb, input_points: pts, input_labels: lbl });
  const [masks] = await processor.post_process_masks(pred_masks, job.inputs.original_sizes, job.inputs.reshaped_input_sizes);
  const scores = iou_scores.data, n = job.w * job.h, k = scores.length;
  const best = Math.max(...scores);
  let pick = 0, area = -1;
  for (let m = 0; m < k; m++) {
    if (scores[m] < best - 0.04) continue;
    let a = 0;
    for (let i = 0; i < n; i++) a += masks.data[m * n + i];
    if (a > area) { area = a; pick = m; }
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = masks.data[pick * n + i] ? 1 : 0;
  return out;
}
