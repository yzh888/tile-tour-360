// node refine.mjs <rawDir> <maskSrcDir> [ids...] [--debug dir]
// For each show room: panos/<id>.8k.jpg (8192x4096), panos/<id>.jpg (4096x2048), and a 4096x2048
// mask whose floor / wall edges are snapped to the photo (guided filter), minus the areas listed
// in mask_fix.json (glass showers, doorways into other rooms, mirrors...).
import sharp from "sharp";
import { readFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { refineMask } from "../js/analyze.js";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..");
const args = process.argv.slice(2);
const dbgAt = args.indexOf("--debug");
const debugDir = dbgAt >= 0 ? args.splice(dbgAt, 2)[1] : null;
const [rawDir, srcDir, ...only] = args;
const fixes = JSON.parse(readFileSync(join(here, "mask_fix.json"), "utf8"));
const W = 4096, H = 2048;
mkdirSync(srcDir, { recursive: true });

const ids = only.length ? only : Object.keys(fixes);
for (const id of ids) {
  const t0 = Date.now();
  const raw = join(rawDir, `${id}.jpg`);
  await sharp(raw, { limitInputPixels: false }).resize(8192, 4096, { fit: "fill" }).jpeg({ quality: 85, mozjpeg: true })
    .toFile(join(root, "panos", `${id}.8k.jpg`));
  await sharp(raw, { limitInputPixels: false }).resize(W, H, { fit: "fill" }).jpeg({ quality: 86, mozjpeg: true })
    .toFile(join(root, "panos", `${id}.jpg`));
  const { data: rgba } = await sharp(raw, { limitInputPixels: false }).resize(W, H, { fit: "fill" }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });

  // the model's own mask, kept aside so this can be re-run
  const src = join(srcDir, `${id}.mask.png`);
  if (!existsSync(src)) copyFileSync(join(root, "panos", `${id}.mask.png`), src);
  const { data: m0 } = await sharp(src).resize(W, H, { fit: "fill", kernel: "cubic" }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const mask = new Uint8ClampedArray(m0.buffer, m0.byteOffset, m0.length);

  const cut = () => {
    for (let y = 0; y < H * 0.52; y++) for (let x = 0; x < W; x++) mask[(y * W + x) * 4] = 0; // no floor above eye level
    for (const [u0, v0, u1, v1, what] of fixes[id] || []) {
      for (let y = Math.floor(v0 * H); y < Math.ceil(v1 * H); y++) for (let x = Math.floor(u0 * W); x < Math.ceil(u1 * W); x++) {
        const i = (y * W + x) * 4;
        if (what !== "wall") mask[i] = 0;
        if (what !== "floor") mask[i + 2] = 0;
      }
    }
  };
  cut();
  refineMask(mask, rgba, W, H, true);
  cut();
  await sharp(Buffer.from(mask.buffer, mask.byteOffset, mask.length), { raw: { width: W, height: H, channels: 4 } })
    .png({ compressionLevel: 9 }).toFile(join(root, "panos", `${id}.mask.png`));

  if (debugDir) {
    const ov = Buffer.alloc(W * H * 3);
    for (let i = 0; i < W * H; i++) {
      const f = mask[i * 4] / 255, wl = mask[i * 4 + 2] / 255;
      ov[i * 3] = rgba[i * 4] * (1 - 0.55 * (f + wl)) + 0.55 * (230 * f + 70 * wl);
      ov[i * 3 + 1] = rgba[i * 4 + 1] * (1 - 0.55 * (f + wl)) + 0.55 * (110 * f + 90 * wl);
      ov[i * 3 + 2] = rgba[i * 4 + 2] * (1 - 0.55 * (f + wl)) + 0.55 * (60 * f + 230 * wl);
    }
    await sharp(ov, { raw: { width: W, height: H, channels: 3 } }).resize(2048, 1024).jpeg({ quality: 85 })
      .toFile(join(debugDir, `${id}.ref.jpg`));
  }
  console.log(id, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
