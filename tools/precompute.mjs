// Analyse the demo panoramas once, offline, with a larger model than the browser uses.
// For each room writes panos/<id>.jpg (4096x2048), panos/<id>.mask.png and panos/<id>.room.json.
//
//   cd tools && npm install && node precompute.mjs <source-dir> [id ...] [--debug <dir>]
//
// <source-dir> holds the original equirectangular JPGs named <id>.jpg (any size, 2:1).
import { AutoModelForSemanticSegmentation, Tensor } from "@huggingface/transformers";
import sharp from "sharp";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import {
  panoViewSpecs, renderPanoView, createPanoAccumulator, toPixelValues, groupProbs, buildRoom, G,
} from "../js/analyze.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dbgAt = args.indexOf("--debug");
const debugDir = dbgAt >= 0 ? args.splice(dbgAt, 2)[1] : null;
const [srcDir, ...ids] = args;
const MODEL = "Xenova/segformer-b5-finetuned-ade-640-640", S = 640;
const AW = 2048, AH = 1024; // analysis resolution

const model = await AutoModelForSemanticSegmentation.from_pretrained(MODEL, { dtype: "q8" });

for (const id of ids) {
  const src = join(srcDir, `${id}.jpg`);
  if (!existsSync(src)) { console.error("missing", src); continue; }
  const t0 = Date.now();
  await sharp(src, { limitInputPixels: false }).resize(4096, 2048, { fit: "fill" }).jpeg({ quality: 84, mozjpeg: true })
    .toFile(join(root, "panos", `${id}.jpg`));
  const { data: eq } = await sharp(src, { limitInputPixels: false }).resize(AW, AH, { fit: "fill" }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });

  const acc = createPanoAccumulator(AW, AH);
  for (const spec of panoViewSpecs(true)) {
    const view = renderPanoView(eq, AW, AH, spec, S);
    const { logits } = await model({ pixel_values: new Tensor("float32", toPixelValues(view, S), [1, 3, S, S]) });
    acc.add(spec, groupProbs(logits.data, logits.dims[2]), logits.dims[2], S);
  }
  const room = buildRoom(acc.labels(), eq, AW, AH, { type: "pano", w: AW, h: AH }, { camH: 1.6 });

  await sharp(Buffer.from(room.mask.buffer), { raw: { width: AW, height: AH, channels: 4 } }).png({ compressionLevel: 9 })
    .toFile(join(root, "panos", `${id}.mask.png`));
  writeFileSync(join(root, "panos", `${id}.room.json`), JSON.stringify({
    camH: room.camH, ceilH: +room.ceilH.toFixed(3), floorRot: +room.floorRot.toFixed(5),
    floorOrigin: room.floorOrigin.map((v) => +v.toFixed(4)), hasWalls: room.hasWalls,
    lut: Buffer.from(room.lut.buffer).toString("base64"),
  }));
  console.log(id, `${((Date.now() - t0) / 1000).toFixed(0)}s`, `ceiling ${room.ceilH.toFixed(2)} m`,
    `walls ${room.hasWalls ? room.outline.length + " verts" : "none"}`);

  if (debugDir) await debug(id, eq, room);
}

async function debug(id, eq, room) {
  mkdirSync(debugDir, { recursive: true });
  const ov = Buffer.from(eq);
  for (let i = 0; i < AW * AH; i++) {
    const g = room.labels[i];
    const col = g === G.FLOOR ? [255, 60, 60] : g === G.WALL ? [60, 110, 255] : g === G.CEIL ? [80, 220, 120] : null;
    if (col) for (let c = 0; c < 3; c++) ov[i * 4 + c] = ov[i * 4 + c] * 0.5 + col[c] * 0.5;
  }
  await sharp(ov, { raw: { width: AW, height: AH, channels: 4 } }).resize(1600, 800).jpeg().toFile(join(debugDir, `${id}.seg.jpg`));
  // top view of the wall outline
  const N = 600, img = Buffer.alloc(N * N * 3, 30), sc = N / 16;
  const plot = (x, z, c) => { const px = Math.round(N / 2 + x * sc), py = Math.round(N / 2 + z * sc); if (px >= 0 && py >= 0 && px < N && py < N) img.set(c, (py * N + px) * 3); };
  for (let k = 0; k < room.lut.length / 4; k++) {
    const r = room.lut[k * 4]; if (!r) continue;
    const th = -Math.PI + ((k + 0.5) / (room.lut.length / 4)) * Math.PI * 2;
    plot(r * Math.sin(th), -r * Math.cos(th), [255, 210, 120]);
  }
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) plot(a / sc, b / sc, [255, 255, 255]);
  await sharp(img, { raw: { width: N, height: N, channels: 3 } }).png().toFile(join(debugDir, `${id}.plan.png`));
}
