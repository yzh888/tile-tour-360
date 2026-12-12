// Materials list and quote for the room on screen: tile area, pieces (with a waste allowance), boxes,
// skirting, adhesive and grout, priced per unit. Figures come from the room as modelled (its current size,
// the walls chosen for tiles, doors and windows taken off), so they move with the sliders.
import { wallsOf, openingsOn } from "./three3d/room.js?v=25";
import { PRICES, QUOTE } from "./catalog.js?v=25";
import { t, L, lang } from "./i18n.js?v=25";

const KEYS = ["N", "E", "S", "W"];

// areas and lengths in m² / m
export function measure(def, size, tiledWalls) {
  const walls = wallsOf(size.w, size.d), d2 = { ...def, size };
  const out = { floor: size.w * size.d, wall: 0, wallCount: 0, skirting: 0 };
  for (const key of KEYS) {
    const W = walls[key], ops = openingsOn(d2, key, W);
    if (tiledWalls.includes(key)) {
      out.wall += W.L * size.h - ops.reduce((s, o) => s + (o.u1 - o.u0) * (o.y1 - o.y0), 0);
      out.wallCount++;
    } else {
      out.skirting += W.L - ops.filter((o) => o.y0 <= 0.001).reduce((s, o) => s + (o.u1 - o.u0), 0);
    }
  }
  return out;
}

const tilePrice = (prices, tile) => prices.tile?.[tile.id] ?? (tile.mine ? QUOTE.mineDefault : PRICES[tile.id] ?? QUOTE.mineDefault);

function tileLine(kind, tile, area, prices, loss) {
  const tw = tile.size[0] / 1000, th = tile.size[1] / 1000, ta = tw * th;
  const lossPct = loss + (QUOTE.layoutLoss[tile.layout || "grid"] || 0) + (ta >= 1.5 ? 2 : 0); // big slabs break more
  const pieces = Math.ceil((area / ta) * (1 + lossPct / 100) - 1e-9);
  const per = QUOTE.box[`${tile.size[0]}x${tile.size[1]}`] || QUOTE.box[`${tile.size[1]}x${tile.size[0]}`] || 0;
  const price = tilePrice(prices, tile);
  return {
    kind, tile, area, lossPct, pieces, per, boxes: per ? Math.ceil(pieces / per) : 0, buyArea: pieces * ta, price,
    priceKey: `tile:${tile.id}`, unit: "perM2", amount: pieces * ta * price,
    joints: area * (1 / tw + 1 / th), kg: area * (ta >= 0.5 ? 6 : ta >= 0.1 ? 5 : 4),
  };
}

export function buildQuote({ def, size, floorTile, wallTile, wallKeys, prices }) {
  const loss = prices.loss ?? QUOTE.loss;
  const m = measure(def, size, wallTile ? wallKeys : []);
  const lines = [];
  if (floorTile) lines.push(tileLine("floor", floorTile, m.floor, prices, loss));
  if (wallTile && m.wall > 0.01) lines.push(tileLine("wall", wallTile, m.wall, prices, loss));
  const tiles = lines.slice();
  if (floorTile && m.skirting > 0.05) {
    const len = Math.ceil(m.skirting * 1.05 * 10) / 10, price = prices.skirting ?? QUOTE.skirting;
    lines.push({ kind: "skirting", len, price, priceKey: "skirting", unit: "perM", amount: len * price });
  }
  if (tiles.length) {
    const bags = Math.ceil(tiles.reduce((s, l) => s + l.kg, 0) / 20), pa = prices.adhesive ?? QUOTE.adhesive;
    lines.push({ kind: "adhesive", qty: bags, price: pa, priceKey: "adhesive", unit: "perBag", amount: bags * pa });
    const tubes = Math.max(1, Math.ceil(tiles.reduce((s, l) => s + l.joints, 0) / 45)), pg = prices.grout ?? QUOTE.grout;
    lines.push({ kind: "grout", qty: tubes, price: pg, priceKey: "grout", unit: "perTube", amount: tubes * pg });
  }
  return { m, lines, loss, wallCount: m.wallCount, total: lines.reduce((s, l) => s + l.amount, 0) };
}

// ---------------------------------------------------------------- wording, shared by the sheet, the text and the image
export const money = (x) => `¥${Math.round(x).toLocaleString(lang === "zh" ? "zh-CN" : "en-AU")}`;
const n2 = (x) => (Math.round(x * 100) / 100).toFixed(2);
export function lineTitle(l) {
  if (l.kind === "floor" || l.kind === "wall") return { tag: t(l.kind === "floor" ? "quoteFloor" : "quoteWall"), name: `${L(l.tile.name)} ${l.tile.size[0]}×${l.tile.size[1]}` };
  return { tag: t({ skirting: "quoteSkirting", adhesive: "quoteAdhesive", grout: "quoteGrout" }[l.kind]), name: l.kind === "skirting" ? t("quoteSkirtingSub") : "" };
}
export function lineCalc(l, q) {
  if (l.kind === "floor" || l.kind === "wall") {
    const where = l.kind === "wall" ? `${t("quoteWalls").replace("{n}", q.wallCount)} · ` : "";
    const box = l.per ? ` · ${l.boxes} ${t("quoteBoxes")}` : ` · ${t("quoteNoBox")}`;
    return `${where}${t("quoteArea")} ${n2(l.area)} ㎡ · ${t("quoteLossShort")} ${l.lossPct}% → ${l.pieces} ${t("quotePieces")}${box}`;
  }
  if (l.kind === "skirting") return `${l.len.toFixed(1)} m`;
  if (l.kind === "adhesive") return `${l.qty} ${t("quoteBags")}`;
  return `${l.qty} ${t("quoteTubes")}`;
}
export const roomLine = (def, size) => t("quoteRoomLine").replace("{room}", L(def.title)).replace("{w}", (+size.w).toFixed(1)).replace("{d}", (+size.d).toFixed(1)).replace("{h}", (+size.h).toFixed(2));

export function quoteText(q, def, size, shop, link) {
  const rows = q.lines.map((l) => {
    const { tag, name } = lineTitle(l);
    return `${tag}${name ? " " + name : ""}: ${lineCalc(l, q)}, ${l.price} ${t(l.unit)} = ${money(l.amount)}`;
  });
  return [`${shop} · ${t("quoteImgTitle")}`, roomLine(def, size), "", ...rows, "", `${t("quoteTotal")} ${money(q.total)}`, t("quoteNoteShort"), link].join("\n");
}

// ---------------------------------------------------------------- the quote as one picture to send on WeChat
export async function quoteImage(q, def, size, { shop, contact, link, snapshot, tiles }) {
  const W = 1080, pad = 64, sans = `-apple-system, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;
  const serif = `Georgia, "Songti SC", "STSong", "Noto Serif SC", serif`;
  const shot = snapshot ? await new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = snapshot; }) : null;
  const shotH = shot ? Math.round(W * 0.56) : 0, rowH = 132;
  const H = shotH + 220 + q.lines.length * rowH + 330;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#f7f3ec"; x.fillRect(0, 0, W, H);
  // the room as it looks now, cropped to fill the band
  if (shot) {
    const s = Math.max(W / shot.width, shotH / shot.height), sw = W / s, sh = shotH / s;
    x.drawImage(shot, (shot.width - sw) / 2, (shot.height - sh) / 2, sw, sh, 0, 0, W, shotH);
    const g = x.createLinearGradient(0, shotH - 160, 0, shotH);
    g.addColorStop(0, "rgba(14,13,11,0)"); g.addColorStop(1, "rgba(14,13,11,0.72)");
    x.fillStyle = g; x.fillRect(0, shotH - 160, W, 160);
    x.fillStyle = "#f4efe6"; x.font = `500 30px ${sans}`; x.textBaseline = "alphabetic";
    x.fillText(tiles, pad, shotH - 34);
  }
  let y = shotH;
  x.fillStyle = "#0e0d0b"; x.fillRect(0, y, W, 190);
  x.fillStyle = "#ead7ab"; x.font = `600 44px ${serif}`; x.textBaseline = "middle";
  x.fillText(shop, pad, y + 66);
  x.fillStyle = "#cdac72"; x.font = `500 30px ${sans}`;
  x.fillText(t("quoteImgTitle"), pad, y + 128);
  const date = new Date().toLocaleDateString(lang === "zh" ? "zh-CN" : "en-AU");
  x.textAlign = "right"; x.fillStyle = "#b3a994"; x.font = `26px ${sans}`;
  x.fillText(date, W - pad, y + 66);
  x.fillText(roomLine(def, size), W - pad, y + 128);
  x.textAlign = "left";
  y += 190 + 30;
  for (const l of q.lines) {
    const { tag, name } = lineTitle(l);
    x.fillStyle = "#8a6d3b"; x.font = `600 26px ${sans}`; x.textBaseline = "alphabetic";
    x.fillText(tag, pad, y + 44);
    const tw = x.measureText(tag).width;
    x.fillStyle = "#1d1a15"; x.font = `600 32px ${sans}`;
    x.fillText(clip(x, name, W - pad * 2 - tw - 260), pad + tw + 18, y + 44);
    x.fillStyle = "#6f675b"; x.font = `25px ${sans}`;
    x.fillText(clip(x, `${lineCalc(l, q)} · ${l.price} ${t(l.unit)}`, W - pad * 2 - 230), pad, y + 92);
    x.textAlign = "right"; x.fillStyle = "#1d1a15"; x.font = `600 34px ${sans}`;
    x.fillText(money(l.amount), W - pad, y + 66);
    x.textAlign = "left";
    x.fillStyle = "rgba(29,26,21,0.12)"; x.fillRect(pad, y + rowH - 6, W - pad * 2, 2);
    y += rowH;
  }
  y += 24;
  x.fillStyle = "#1d1a15"; x.font = `600 34px ${sans}`;
  x.fillText(t("quoteTotal"), pad, y + 50);
  x.textAlign = "right"; x.fillStyle = "#8a6d3b"; x.font = `700 60px ${sans}`;
  x.fillText(money(q.total), W - pad, y + 56);
  x.textAlign = "left";
  y += 110;
  x.fillStyle = "#6f675b"; x.font = `24px ${sans}`;
  for (const line of wrap(x, t("quoteNoteShort"), W - pad * 2)) { x.fillText(line, pad, y); y += 36; }
  y += 10;
  x.fillStyle = "#1d1a15"; x.font = `26px ${sans}`;
  x.fillText(contact, pad, y); y += 42;
  x.fillStyle = "#8a6d3b"; x.font = `22px ${sans}`;
  x.fillText(clip(x, link, W - pad * 2), pad, y);
  return c.toDataURL("image/jpeg", 0.9);
}
function clip(x, s, w) {
  if (x.measureText(s).width <= w) return s;
  while (s.length > 1 && x.measureText(s + "…").width > w) s = s.slice(0, -1);
  return s + "…";
}
// Chinese breaks between any two characters, English only between words
function wrap(x, s, w) {
  const out = [];
  let line = "";
  for (const tok of s.match(/[A-Za-z0-9'’.,;:!?()%-]+\s*|\s+|./gu) || []) {
    if (line && x.measureText(line + tok.trimEnd()).width > w) { out.push(line.trimEnd()); line = tok.trimStart(); } else line += tok;
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}
