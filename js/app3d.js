// TileTour 3D: the show rooms are modelled in three.js, so tiles sit exactly on the floor and walls.
import { SHOP, TILES, FINISH, LAYOUT, QUOTE } from "./catalog.js?v=23";
import { lang, t, L, setLang, applyStatic } from "./i18n.js?v=23";
import { swatch, cropToTile } from "./tilesheet.js?v=23";
import { Viewer } from "./three3d/viewer.js?v=23";
import { ROOMS3D, GROUPS3D } from "./three3d/rooms.js?v=23";
import { encodeState, decodeState, drawQR, panoJpeg, copyText, inWeChat } from "./share3d.js?v=23";
import { buildQuote, lineTitle, lineCalc, roomLine, money, quoteText, quoteImage } from "./quote.js?v=23";

const $ = (id) => document.getElementById(id);
const viewer = new Viewer($("view"));
let def = null, size = null;
const picks = {}; // room id -> { floor, wall } tile ids ("plain" = untiled)
const sizes = {}; // room id -> size the visitor set

// ================================================================ tiles
let myTiles = [];
function loadMyTiles() {
  try { myTiles = JSON.parse(localStorage.getItem("tt-mytiles") || "[]").map(fromStored); } catch { myTiles = []; }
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
const allTiles = () => [...TILES, ...myTiles];
const tileById = (id) => allTiles().find((x) => x.id === id);
const cur = (surface) => picks[def.id][surface];

async function chooseTile(surface, id) {
  picks[def.id][surface] = id;
  renderPanel();
  syncUrl();
  const tile = tileById(id);
  try { await viewer.setTile(surface, tile || null); } catch (e) { console.error(e); toast(t("loadFail")); }
}

// ================================================================ rooms
let busy = false;
async function goTo(id, first = false) {
  const next = ROOMS3D.find((r) => r.id === id) || ROOMS3D[0];
  if (busy || (!first && def?.id === next.id)) return;
  busy = true;
  if (!first) { $("fade").classList.add("on"); await wait(350); }
  def = next;
  size = sizes[def.id] || { ...def.size };
  picks[def.id] = picks[def.id] || { floor: def.defaults.floor, wall: def.defaults.wall };
  try {
    await viewer.setRoom(def, size);
    await Promise.all(["floor", "wall"].map((s) => viewer.setTile(s, tileById(cur(s)) || null)));
  } catch (e) { console.error(e); toast(t("loadFail")); }
  $("roomTitle").textContent = L(def.title);
  syncUrl(true);
  renderPanel();
  syncLayout();
  $("fade").classList.remove("on");
  showHint();
  busy = false;
}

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
  const bits = [`${tile.size[0]} × ${tile.size[1]}`, FINISH[tile.finish]?.[lang], LAYOUT[tile.layout || "grid"]?.[lang]];
  if (tile.series) bits.push(L(tile.series));
  return bits.filter(Boolean).join(" · ");
}
const plainName = (s) => t(s === "floor" ? "plainFloor" : "plainWall");
const featureWalls = () => (def.tileWalls === "all" ? ["N", "E", "S", "W"] : def.tileWalls || []);
function wallsNote() {
  const sel = viewer.wallSel || new Set(featureWalls()), n = sel.size;
  if (n === 4) return t("allWalls");
  if (!n) return t("noWalls");
  const f = featureWalls();
  if (n === f.length && f.every((k) => sel.has(k))) return t("featureWall");
  return t("someWalls").replace("{n}", n);
}
// which walls carry the tiles: presets, or a tap on a wall while the wall tab is open
function setWallScope(keys) {
  viewer.setWallSel(keys);
  (viewer.wallPreset ||= {})[def.id] = keys;
  renderPanel();
  syncUrl();
}
document.querySelectorAll("[data-scope]").forEach((b) => (b.onclick = () => setWallScope(b.dataset.scope === "all" ? ["N", "E", "S", "W"] : featureWalls())));
viewer.onWallTap = (key) => {
  if (activeSurface !== "wall" || cur("wall") === "plain") return false;
  const sel = new Set(viewer.wallSel);
  const on = !sel.has(key);
  on ? sel.add(key) : sel.delete(key);
  setWallScope([...sel]);
  toast(t(on ? "wallOn" : "wallOff"), 1400);
  return true;
};
function renderPanel() {
  if (!def) return;
  const id = cur(activeSurface), tile = tileById(id);
  $("pickedName").textContent = tile ? L(tile.name) : plainName(activeSurface);
  $("pickedSpec").textContent = [tile ? specLine(tile) : t("original"), activeSurface === "wall" ? wallsNote() : ""].filter(Boolean).join(" · ");
  $("wallScope").hidden = activeSurface !== "wall";
  const sel = viewer.wallSel || new Set(), f = featureWalls();
  document.querySelectorAll("[data-scope]").forEach((b) => b.classList.toggle("on", b.dataset.scope === "all" ? sel.size === 4 : sel.size === f.length && f.every((k) => sel.has(k))));
  const grid = $("tileGrid");
  grid.innerHTML = "";
  const card = (cid, name, sub, swatchFn, cls = "") => {
    const b = document.createElement("button");
    b.className = `tcard ${cls}` + (cid === id ? " on" : "");
    b.innerHTML = `<span class="sw"></span><span class="nm"></span><span class="sp"></span>`;
    b.querySelector(".nm").textContent = name;
    b.querySelector(".sp").textContent = sub;
    swatchFn(b.querySelector(".sw"));
    grid.appendChild(b);
    return b;
  };
  card("plain", plainName(activeSurface), t("original"), (el) => {
    el.style.background = activeSurface === "floor" ? "linear-gradient(135deg,#a9a59e,#8f8b84)" : "linear-gradient(135deg,#f1ede6,#d9d4cb)";
  }).onclick = () => chooseTile(activeSurface, "plain");
  for (const tile of allTiles()) {
    if (tile.surface !== "both" && tile.surface !== activeSurface) continue;
    const b = card(tile.id, L(tile.name), specLine(tile), (el) => {
      if (swatchCache.has(tile.id)) el.style.backgroundImage = `url(${swatchCache.get(tile.id)})`;
      else swatch(tile, 180).then((u) => { swatchCache.set(tile.id, u); el.style.backgroundImage = `url(${u})`; }).catch(() => {});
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
        for (const s of ["floor", "wall"]) if (cur(s) === tile.id) chooseTile(s, def.defaults[s]);
        renderPanel();
      };
      b.appendChild(del);
    }
  }
  card("add", t("addTile"), t("addTileSub"), (el) => { el.classList.add("add"); el.innerHTML = `<svg><use href="#i-plus"/></svg>`; }, "addcard")
    .onclick = () => $("fileTile").click();
}

// compare: hold to see the room untiled
const cmp = $("btnCompare");
let held = false;
const hold = (on) => (e) => {
  e.preventDefault();
  if (held === on) return;
  held = on;
  cmp.classList.toggle("held", on);
  for (const s of ["floor", "wall"]) viewer.setTile(s, on ? null : tileById(cur(s)) || null);
};
cmp.addEventListener("pointerdown", hold(true));
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => cmp.addEventListener(ev, hold(false)));
$("btnAsk").onclick = () => toast(L(SHOP.contact), 4500);

// ---- add a tile from a photo (shared with the photo mode through localStorage)
let pendingTileImg = null;
const SIZES = [[300, 300], [600, 600], [800, 800], [600, 1200], [750, 1500], [900, 1800], [300, 600], [300, 75], [100, 100]];
const fillSelect = (sel, items) => { sel.innerHTML = items.map(([v, label]) => `<option value="${v}">${label}</option>`).join(""); };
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
  const sz = $("tileSize").value.split("x").map(Number);
  const crop = cropToTile(pendingTileImg, sz, 220);
  const ctx = $("tilePreview").getContext("2d");
  ctx.fillStyle = "#1d1a15"; ctx.fillRect(0, 0, 220, 220);
  const s = Math.min(200 / crop.width, 200 / crop.height);
  ctx.drawImage(crop, (220 - crop.width * s) / 2, (220 - crop.height * s) / 2, crop.width * s, crop.height * s);
}
$("tileSize").onchange = drawTilePreview;
$("tileCancel").onclick = () => { $("tileModal").hidden = true; };
$("tileForm").onsubmit = (e) => {
  e.preventDefault();
  const sz = $("tileSize").value.split("x").map(Number);
  const stored = {
    id: `mine-${Date.now()}`, name: $("tileName").value.trim() || `${t("myTile")} ${myTiles.length + 1}`, size: sz,
    surface: $("tileUse").value, finish: $("tileFinish").value, layout: $("tileLayout").value, grout: $("tileGrout").value,
    data: cropToTile(pendingTileImg, sz, 640).toDataURL("image/jpeg", 0.86),
  };
  const tile = fromStored(stored);
  myTiles.push(tile);
  saveMyTiles();
  $("tileModal").hidden = true;
  const go = () => {
    const surf = stored.surface === "both" ? activeSurface : stored.surface;
    if (surf !== activeSurface) setSurface(surf);
    chooseTile(surf, tile.id);
  };
  if (tile.img.complete) go(); else tile.img.onload = go;
};
$("fileTile").onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const im = new Image();
  im.onload = () => openTileModal(im);
  im.src = URL.createObjectURL(f);
};

// ================================================================ room size
const SL = { w: "sizeW", d: "sizeD", h: "sizeH" };
function syncLayout() {
  for (const [k, id] of Object.entries(SL)) {
    const el = $(id), lim = def.limits[k];
    el.min = lim[0]; el.max = lim[1]; el.value = size[k];
    $(`${id}Val`).textContent = `${(+size[k]).toFixed(k === "h" ? 2 : 1)} m`;
  }
}
let sizeTimer;
for (const [k, id] of Object.entries(SL)) {
  $(id).oninput = () => {
    size = { ...size, [k]: +$(id).value };
    sizes[def.id] = size;
    $(`${id}Val`).textContent = `${size[k].toFixed(k === "h" ? 2 : 1)} m`;
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => viewer.resizeRoom(size), 120);
  };
}
$("sizeReset").onclick = () => { size = { ...def.size }; delete sizes[def.id]; syncLayout(); viewer.resizeRoom(size); };
$("btnLayout").onclick = () => { $("layoutPanel").hidden = !$("layoutPanel").hidden; };
$("layoutDone").onclick = () => { $("layoutPanel").hidden = true; };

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
  for (const g of GROUPS3D) {
    const rooms = ROOMS3D.filter((r) => r.group === g.id);
    if (!rooms.length) continue;
    const row = rowFor(L(g.name));
    for (const r of rooms) {
      const b = roomCard(`thumbs3d/${r.id}.jpg`, L(r.title), `${L(r.style)} · ${r.size.w}×${r.size.d} m`, def?.id === r.id);
      b.onclick = () => { closeGallery(); goTo(r.id); };
      row.appendChild(b);
    }
  }
  const row = rowFor(t("photoMode"));
  const up = document.createElement("a");
  up.className = "rcard upload";
  up.href = "photo.html";
  up.innerHTML = `<div class="ph"><svg><use href="#i-camera"/></svg></div><div class="meta"><span class="nm"></span><span class="st"></span></div>`;
  up.querySelector(".nm").textContent = t("photoMode");
  up.querySelector(".st").textContent = t("photoModeSub");
  row.appendChild(up);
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
$("heroExplore").onclick = () => { $("landing").hidden = true; openGallery(); };

// ================================================================ view mode, save, full screen
function setMode(m) {
  viewer.setMode(m);
  const doll = m === "doll";
  $("btnMode").classList.toggle("on", doll);
  $("btnMode").title = t(doll ? "walk" : "doll");
  $("btnMode").setAttribute("aria-label", $("btnMode").title);
  showHint();
}
$("btnMode").onclick = () => setMode(viewer.mode === "doll" ? "walk" : "doll");

// HD: path trace the current view until it looks like a rendered photo
let hdBusy = false;
$("btnHD").onclick = async () => {
  if (viewer.hd?.active) { viewer.stopHD(); return; }
  if (hdBusy) return;
  hdBusy = true;
  $("btnHD").classList.add("on");
  hintStay(t("hdLoading"));
  try {
    await viewer.startHD();
    hintStay(t("hdHint"));
  } catch (e) {
    console.error(e);
    $("btnHD").classList.remove("on");
    hintStay(null);
    toast(t("hdFail"), 3500);
  }
  hdBusy = false;
};
viewer.onHD = (f) => {
  if (f === null) { $("btnHD").classList.remove("on"); hintStay(null); return; }
  if (f >= 1) { $("btnHD").classList.remove("on"); hintStay(t("hdDone")); setTimeout(() => { if (viewer.hd?.active) hintStay(null); }, 4000); return; }
  if (f > 0.02) hintStay(`${t("hdProgress")} ${Math.round(f * 100)}%`);
};
function hintStay(text) {
  const h = $("hint");
  clearTimeout(showHint.timer);
  if (text == null) { h.classList.remove("stay"); h.classList.add("off"); return; }
  h.textContent = text;
  h.classList.remove("off");
  h.classList.add("stay");
}
function saveImage() {
  const src = viewer.snapshot();
  const img = new Image();
  img.onload = () => {
    const out = document.createElement("canvas");
    out.width = img.width; out.height = img.height;
    const ctx = out.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const names = ["floor", "wall"].map((s) => tileById(cur(s))).filter(Boolean).map((x) => `${L(x.name)} ${x.size[0]}×${x.size[1]}`);
    const fs = Math.max(14, Math.round(out.width / 55)), pad = fs * 0.9;
    ctx.fillStyle = "rgba(14,13,11,0.55)";
    ctx.fillRect(0, out.height - fs * 2.6, out.width, fs * 2.6);
    ctx.fillStyle = "#ead7ab";
    ctx.font = `600 ${fs}px Georgia, "Songti SC", serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(SHOP.name, pad, out.height - fs * 1.3);
    ctx.fillStyle = "#f4efe6";
    ctx.font = `${Math.round(fs * 0.8)}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    const w0 = ctx.measureText(SHOP.name).width;
    ctx.fillText(names.join("  ·  ") || L(def.title), pad * 2 + w0 * 1.25, out.height - fs * 1.3);
    showSave(out.toDataURL("image/jpeg", 0.9), t("saveHint"), "tiletour-3d.jpg");
  };
  img.src = src;
}
function showSave(url, hint, name) {
  $("saveImg").src = url;
  $("saveLink").href = url;
  $("saveLink").download = name;
  $("saveHint").textContent = hint;
  $("saveModal").hidden = false;
}
$("saveClose").onclick = () => { $("saveModal").hidden = true; };

// ================================================================ share: the design in a link, a QR code, a 720° panorama
// Tiles someone photographed themselves live only on their device, so the link carries the room's default instead.
const shareTile = (s) => (String(cur(s)).startsWith("mine-") ? def.defaults[s] : cur(s));
function shareUrl() {
  const hash = encodeState({ room: def.id, floor: shareTile("floor"), wall: shareTile("wall"), walls: viewer.wallSel || [], size, eye: viewer.eye, view: viewer.view });
  return { hash, url: location.origin + location.pathname + location.search + hash };
}
// the address bar always holds the current design, so WeChat's own "···" share sends it too
function syncUrl(force = false) {
  if (!def || !viewer.eye || (busy && !force)) return;
  const { hash } = shareUrl();
  if (location.hash !== hash) history.replaceState(null, "", location.search + hash);
}
setInterval(syncUrl, 1500);

function openShare() {
  syncUrl(true);
  const { url } = shareUrl();
  $("shareUrl").value = url;
  drawQR($("qrCanvas"), url, 240);
  const notes = [t(inWeChat ? "shareWx" : "shareScan")];
  if (String(cur("floor")).startsWith("mine-") || String(cur("wall")).startsWith("mine-")) notes.push(t("shareMine"));
  $("shareNote").textContent = notes.join(" ");
  $("shareNative").hidden = !navigator.share || inWeChat;
  $("shareModal").hidden = false;
}
$("btnShare").onclick = openShare;
$("shareClose").onclick = () => { $("shareModal").hidden = true; };
$("shareCopy").onclick = async () => toast(t((await copyText($("shareUrl").value)) ? "copied" : "copyFail"), 3000);
$("shareUrl").onfocus = (e) => e.target.select();
$("shareNative").onclick = () => navigator.share({ title: t("docTitle3d"), text: `${SHOP.name} · ${L(def.title)}`, url: $("shareUrl").value }).catch(() => {});
$("shareImage").onclick = () => { $("shareModal").hidden = true; saveImage(); };
$("sharePano").onclick = async () => {
  $("shareModal").hidden = true;
  if (viewer.hd?.active) viewer.stopHD();
  $("progressText").textContent = t("panoMaking");
  $("progressBar").style.width = "0%";
  $("progress").hidden = false;
  await wait(60);
  try {
    const canvas = await viewer.panorama(undefined, (f) => { $("progressBar").style.width = `${Math.round(f * 100)}%`; });
    const blob = await panoJpeg(canvas);
    const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    showSave(url, t("panoHint"), `tiletour-720-${def.id}.jpg`);
  } catch (e) { console.error(e); toast(t("panoFail"), 3500); }
  $("progress").hidden = true;
};

// phone motion: turn the phone to look around
$("btnTilt").onclick = async () => {
  const on = !viewer.gyro;
  try { await viewer.setGyro(on); } catch { toast(t("gyroDenied")); return; }
  $("btnTilt").classList.toggle("on", on);
  if (!on) return;
  if (viewer.mode !== "walk") setMode("walk");
  toast(t("gyroOn"), 2600);
  setTimeout(() => { if (viewer.gyro && viewer.gyro.yaw == null) toast(t("gyroNone"), 3500); }, 1800);
};

// ================================================================ materials list & quote
let qp = {};
try { qp = JSON.parse(localStorage.getItem("tt-quote") || "{}"); } catch { qp = {}; }
qp.tile ||= {};
const saveQp = () => { try { localStorage.setItem("tt-quote", JSON.stringify(qp)); } catch { /* full */ } };
const quoteNow = () => buildQuote({
  def, size, floorTile: tileById(cur("floor")) || null, wallTile: tileById(cur("wall")) || null,
  wallKeys: [...(viewer.wallSel || [])], prices: qp,
});
function renderQuote() {
  const q = quoteNow();
  $("quoteRoom").textContent = roomLine(def, size);
  $("quoteLoss").value = q.loss;
  const box = $("quoteLines");
  box.innerHTML = "";
  if (!q.lines.length) {
    const p = document.createElement("p");
    p.className = "q-empty";
    p.textContent = t("quoteNothing");
    box.appendChild(p);
  }
  q.lines.forEach((l, i) => {
    const { tag, name } = lineTitle(l);
    const row = document.createElement("div");
    row.className = "q-line";
    row.innerHTML = `<div class="q-top"><span class="q-tag"></span><span class="q-name"></span><b class="q-amt"></b></div>
      <div class="q-calc"></div><label class="q-price"><span></span><input type="number" inputmode="decimal" min="0" step="1" /><em></em></label>`;
    row.querySelector(".q-tag").textContent = tag;
    row.querySelector(".q-name").textContent = name;
    row.querySelector(".q-amt").textContent = money(l.amount);
    row.querySelector(".q-calc").textContent = lineCalc(l, q);
    row.querySelector(".q-price span").textContent = t("quotePrice");
    row.querySelector(".q-price em").textContent = t(l.unit);
    const inp = row.querySelector("input");
    inp.value = l.price;
    inp.oninput = () => {
      const v = Math.max(0, +inp.value || 0), k = l.priceKey;
      if (k.startsWith("tile:")) qp.tile[k.slice(5)] = v; else qp[k] = v;
      saveQp();
      updateQuoteSums();
    };
    row.dataset.i = i;
    box.appendChild(row);
  });
  $("quoteTotal").textContent = money(q.total);
}
// typing a number: refresh the figures only, so the field keeps focus
function updateQuoteSums() {
  const q = quoteNow();
  document.querySelectorAll("#quoteLines .q-line").forEach((row) => {
    const l = q.lines[+row.dataset.i];
    if (!l) return;
    row.querySelector(".q-amt").textContent = money(l.amount);
    row.querySelector(".q-calc").textContent = lineCalc(l, q);
  });
  $("quoteTotal").textContent = money(q.total);
}
$("quoteLoss").oninput = () => {
  qp.loss = Math.min(30, Math.max(0, Math.round(+$("quoteLoss").value || 0)));
  saveQp();
  updateQuoteSums();
};
$("btnQuote").onclick = () => { $("layoutPanel").hidden = true; renderQuote(); $("quoteModal").hidden = false; };
$("quoteClose").onclick = () => { $("quoteModal").hidden = true; };
$("quoteSize").onclick = () => { $("quoteModal").hidden = true; $("layoutPanel").hidden = false; };
$("quoteCopy").onclick = async () => {
  syncUrl(true);
  const q = quoteNow();
  if (!q.lines.length) { toast(t("quoteNothing"), 3000); return; }
  toast(t((await copyText(quoteText(q, def, size, SHOP.name, shareUrl().url))) ? "quoteCopied" : "copyFail"), 2600);
};
$("quoteImage").onclick = async () => {
  syncUrl(true);
  const q = quoteNow();
  if (!q.lines.length) { toast(t("quoteNothing"), 3000); return; }
  const tiles = ["floor", "wall"].map((s) => tileById(cur(s))).filter(Boolean).map((x) => `${L(x.name)} ${x.size[0]}×${x.size[1]}`).join("  ·  ");
  const url = await quoteImage(q, def, size, { shop: SHOP.name, contact: L(SHOP.contact), link: shareUrl().url, snapshot: viewer.snapshot(), tiles });
  $("quoteModal").hidden = true;
  showSave(url, t("quoteImgHint"), `tiletour-quote-${def.id}.jpg`);
};
$("btnFull").onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast(t("noFull")));
};

// ================================================================ helpers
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
  h.textContent = t(viewer.mode === "doll" ? "hintDoll" : "hint3d");
  h.classList.remove("off");
  clearTimeout(showHint.timer);
  showHint.timer = setTimeout(() => h.classList.add("off"), 5000);
}
viewer.onInput = () => $("hint").classList.add("off");

function applyLang() {
  applyStatic();
  document.title = t("docTitle3d");
  $("btnLang").textContent = lang === "zh" ? "EN" : "中";
  $("shopName").textContent = SHOP.name;
  $("tagline").textContent = L(SHOP.tagline);
  if (def) $("roomTitle").textContent = L(def.title);
  $("btnMode").title = t(viewer.mode === "doll" ? "walk" : "doll");
  renderPanel();
  if (!$("gallery").hidden) renderGallery();
}
$("btnLang").onclick = () => { setLang(lang === "zh" ? "en" : "zh"); applyLang(); };

// ================================================================ boot
loadMyTiles();
applyLang();
// a shared link (#room&f=..&w=..): take what checks out, fall back to the room's defaults for the rest
const shared = decodeState(location.hash);
const sharedDef = ROOMS3D.find((r) => r.id === shared.room);
if (sharedDef) {
  const okTile = (id, surf) => id === "plain" || TILES.some((x) => x.id === id && (x.surface === "both" || x.surface === surf));
  if (shared.floor || shared.wall) {
    picks[sharedDef.id] = {
      floor: okTile(shared.floor, "floor") ? shared.floor : sharedDef.defaults.floor,
      wall: okTile(shared.wall, "wall") ? shared.wall : sharedDef.defaults.wall,
    };
  }
  if (shared.size) {
    const cl = (v, [a, b]) => Math.min(b, Math.max(a, v)), lim = sharedDef.limits;
    sizes[sharedDef.id] = { w: cl(shared.size.w, lim.w), d: cl(shared.size.d, lim.d), h: cl(shared.size.h, lim.h) };
  }
  if (shared.walls) (viewer.wallPreset ||= {})[sharedDef.id] = shared.walls;
}
viewer.loadEnvironment("env/park_4k.jpg")
  .then(() => goTo(sharedDef ? sharedDef.id : ROOMS3D[0].id, true))
  .then(() => {
    if (sharedDef && shared.cam) {
      // stand where the sender stood, and turn slowly until the first touch
      viewer.eye.x = Math.min(size.w - 0.3, Math.max(0.3, shared.cam.x));
      viewer.eye.z = Math.min(size.d - 0.3, Math.max(0.3, shared.cam.z));
      viewer.view.yaw = shared.cam.yaw;
      viewer.view.pitch = Math.min(80, Math.max(-80, shared.cam.pitch));
      viewer.spin = 0.08;
    }
    viewer.start();
    $("loader").classList.add("off");
    if (!sharedDef) $("landing").hidden = false;
    else if (shared.cam) {
      hintStay(t("sharedHint"));
      setTimeout(() => hintStay(null), 6000);
    }
  })
  .catch((err) => { $("loader").lastElementChild.textContent = t("loadFail"); console.error(err); });
addEventListener("hashchange", () => { const id = decodeState(location.hash).room; if (ROOMS3D.some((r) => r.id === id)) goTo(id); });

window.tileTour3d = { viewer, goTo, chooseTile };
