// Lays tiles of a given size onto a canvas with grout lines, so the shader can repeat it.
// A sheet always ends on grout lines, so it repeats without seams.
//
// spec: {
//   size: [w, h] in mm, layout: "grid" | "stagger" | "diagonal",
//   grout: { mm, color }, jitter: brightness variation per tile (0..0.1),
//   mat: material image URL, matMeters: metres one material image spans
//   single: true -> the whole image is one tile (photos of a real tile)
//   sheet: URL of a ready-made texture instead, with sheetMeters: [w, h]
// }

const cache = new Map();
const MAX_PX = 2048;

export function loadImage(src) {
  if (!cache.has(src)) {
    cache.set(src, new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    }));
  }
  return cache.get(src);
}

// small deterministic random so a tile looks the same every time it is chosen
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// relief: also return a grey canvas (white tile face, black joint, a small bevel between) for bump/roughness
// flat: no painted bevel highlights (real lighting does that in 3D)
export async function buildSheet(spec, seed = 7, { maxPx = MAX_PX, thumb = false, relief = false, flat = false } = {}) {
  if (spec.sheet) {
    const im = await loadImage(spec.sheet);
    return { canvas: im, size: spec.sheetMeters };
  }
  const img = spec.img || (await loadImage(thumb && spec.thumb ? spec.thumb : maxPx >= 4096 && spec.mat4k ? spec.mat4k : spec.mat));
  const MAX = maxPx;
  const tw = spec.size[0] / 1000, th = spec.size[1] / 1000;
  const cols = Math.max(1, Math.min(14, Math.round(3.2 / tw)));
  const rows = Math.max(1, Math.min(14, Math.round(3.2 / th)));
  const sw = cols * tw, sh = rows * th;
  const ppm = Math.min(MAX / sw, MAX / sh, 1400); // pixels per metre
  const W = Math.round(sw * ppm), H = Math.round(sh * ppm);
  const tpw = W / cols, tph = H / rows;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  let rcv = null, rctx = null;
  if (relief) {
    rcv = document.createElement("canvas");
    rcv.width = W; rcv.height = H;
    rctx = rcv.getContext("2d");
    rctx.fillStyle = "#000"; rctx.fillRect(0, 0, W, H);
  }
  const rand = rng(seed);
  // joints are drawn a little wider than life so they survive being seen from across a room
  const g = Math.max(thumb ? 0.8 : 1.8, ((spec.grout?.mm ?? 2) / 1000) * ppm * 1.5);
  const groutColor = spec.grout?.color || "#d9d4ca";
  const matPpm = spec.single ? 0 : img.width / (spec.matMeters || 1.2);

  const drawTile = (x, y, crop, flip, shade) => {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, tpw, tph); ctx.clip();
    if (flip) { ctx.translate(x + tpw, y + tph); ctx.rotate(Math.PI); } else ctx.translate(x, y);
    ctx.drawImage(img, crop[0], crop[1], crop[2], crop[3], 0, 0, tpw, tph);
    ctx.restore();
    if (shade) { ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade})` : `rgba(0,0,0,${-shade})`; ctx.fillRect(x, y, tpw, tph); }
    // grout on the top and left edge of every tile covers every joint once
    ctx.fillStyle = groutColor;
    ctx.fillRect(x, y, tpw, g);
    ctx.fillRect(x, y, g, tph);
    if (rctx) {
      const b = Math.max(1, ppm * 0.0016); // ~1.5 mm eased edge
      rctx.fillStyle = "#000"; rctx.fillRect(x, y, tpw, tph);
      rctx.fillStyle = "#8a8a8a"; rctx.fillRect(x + g, y + g, tpw - g, tph - g);
      rctx.fillStyle = "#fff"; rctx.fillRect(x + g + b, y + g + b, tpw - g - 2 * b, tph - g - 2 * b);
    }
    if (flat) return;
    // a hint of bevel so joints read as edges, not painted lines
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(x + g, y + g, tpw - g, 1);
    ctx.fillRect(x + g, y + g, 1, tph - g);
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(x + g, y + tph - 1, tpw - g, 1);
    ctx.fillRect(x + tpw - 1, y + g, 1, tph - g);
  };

  for (let r = 0; r < rows; r++) {
    const off = spec.layout === "stagger" && r % 2 ? tpw / 2 : 0;
    for (let c = 0; c < cols; c++) {
      let crop;
      if (spec.single) crop = [0, 0, img.width, img.height];
      else {
        const cw = Math.min(img.width, tw * matPpm), ch = Math.min(img.height, th * matPpm);
        crop = [rand() * (img.width - cw), rand() * (img.height - ch), cw, ch];
      }
      const flip = spec.single ? spec.flip && rand() < 0.5 : rand() < 0.5;
      const shade = (spec.jitter ?? 0.02) * (rand() * 2 - 1);
      const x = c * tpw + off, y = r * tph;
      drawTile(x, y, crop, flip, shade);
      if (x + tpw > W + 0.5) drawTile(x - W, y, crop, flip, shade);
    }
  }
  return { canvas: cv, size: [sw, sh], relief: rcv };
}

// A small square preview of about 1.6 m of the tile laid out, for the picker cards
export async function swatch(spec, px = 160) {
  const { canvas, size } = await buildSheet(spec, 7, { maxPx: px * 3, thumb: true });
  const cv = document.createElement("canvas");
  cv.width = cv.height = px;
  const ctx = cv.getContext("2d");
  const span = Math.min(1.6, size[0], size[1]); // metres shown
  const sx = (canvas.width / size[0]) * span, sy = (canvas.height / size[1]) * span;
  if (spec.layout === "diagonal") {
    ctx.translate(px / 2, px / 2); ctx.rotate(Math.PI / 4); ctx.scale(1.42, 1.42); ctx.translate(-px / 2, -px / 2);
  }
  ctx.drawImage(canvas, 0, 0, sx, sy, 0, 0, px, px);
  return cv.toDataURL("image/jpeg", 0.85);
}

// Turn a photo of one tile into its material: centre-crop to the tile's proportions
export function cropToTile(img, size, maxPx = 768) {
  const ar = size[0] / size[1];
  let cw = img.width, ch = img.height;
  if (cw / ch > ar) cw = ch * ar; else ch = cw / ar;
  const s = Math.min(1, maxPx / Math.max(cw, ch));
  const cv = document.createElement("canvas");
  cv.width = Math.round(cw * s); cv.height = Math.round(ch * s);
  cv.getContext("2d").drawImage(img, (img.width - cw) / 2, (img.height - ch) / 2, cw, ch, 0, 0, cv.width, cv.height);
  return cv;
}
