// Sharing a design: the whole state lives in the link (#room&f=..&w=..&ws=..&sz=..&cam=..), so a static
// page can hand it on and whoever opens it lands in the same spot. Also the QR code and the 360° metadata
// that makes a panorama JPEG open as a 360° photo in viewers that understand Google's GPano XMP.
import qrcode from "../vendor/qrcode/qrcode.mjs";

const r2 = (x) => Math.round(x * 100) / 100;

// state -> "#living&f=calacatta&w=portoro&ws=W&sz=5.4x4.4x2.9&cam=4.64,3.7,-63,-8"
export function encodeState({ room, floor, wall, walls, size, eye, view }) {
  const p = [room, `f=${floor}`, `w=${wall}`, `ws=${[...walls].sort().join("") || "-"}`];
  if (size) p.push(`sz=${r2(size.w)}x${r2(size.d)}x${r2(size.h)}`);
  if (eye && view) p.push(`cam=${r2(eye.x)},${r2(eye.z)},${Math.round(view.yaw)},${Math.round(view.pitch)}`);
  return "#" + p.join("&");
}

// "#living&f=..": room id plus whatever else is there; nothing is trusted until the caller checks it
export function decodeState(hash) {
  const [room, ...kv] = (hash || "").replace(/^#/, "").split("&");
  const q = new URLSearchParams(kv.join("&"));
  const out = { room: decodeURIComponent(room || "") };
  if (q.has("f")) out.floor = q.get("f");
  if (q.has("w")) out.wall = q.get("w");
  if (q.has("ws")) out.walls = q.get("ws") === "-" ? [] : [...q.get("ws")].filter((c) => "NESW".includes(c));
  const sz = (q.get("sz") || "").split("x").map(Number);
  if (sz.length === 3 && sz.every((x) => x > 0)) out.size = { w: sz[0], d: sz[1], h: sz[2] };
  const cam = (q.get("cam") || "").split(",").map(Number);
  if (cam.length === 4 && cam.every(Number.isFinite)) out.cam = { x: cam[0], z: cam[1], yaw: cam[2], pitch: cam[3] };
  return out;
}

// QR code on a canvas, dark modules on white with the standard quiet zone
export function drawQR(canvas, text, px = 232) {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, cell = Math.floor(px / (n + quiet * 2));
  const size = cell * (n + quiet * 2);
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#0e0d0b";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
  return canvas;
}

// JPEG blob with an XMP segment that marks it as a full 360° x 180° equirectangular panorama
export async function panoJpeg(canvas, quality = 0.92) {
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
  const jpg = new Uint8Array(await blob.arrayBuffer());
  const W = canvas.width, H = canvas.height;
  const xmp = `http://ns.adobe.com/xap/1.0/\0<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>` +
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
    `<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:ProjectionType="equirectangular" ` +
    `GPano:UsePanoramaViewer="True" GPano:FullPanoWidthPixels="${W}" GPano:FullPanoHeightPixels="${H}" ` +
    `GPano:CroppedAreaImageWidthPixels="${W}" GPano:CroppedAreaImageHeightPixels="${H}" GPano:CroppedAreaLeftPixels="0" ` +
    `GPano:CroppedAreaTopPixels="0" GPano:PoseHeadingDegrees="0"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const body = new TextEncoder().encode(xmp);
  const seg = new Uint8Array(4 + body.length);
  seg[0] = 0xff; seg[1] = 0xe1; seg[2] = ((body.length + 2) >> 8) & 0xff; seg[3] = (body.length + 2) & 0xff;
  seg.set(body, 4);
  // after the SOI marker and the JFIF APP0 segment, if there is one
  let at = 2;
  if (jpg[2] === 0xff && jpg[3] === 0xe0) at = 4 + ((jpg[4] << 8) | jpg[5]);
  const out = new Uint8Array(jpg.length + seg.length);
  out.set(jpg.subarray(0, at), 0);
  out.set(seg, at);
  out.set(jpg.subarray(at), at + seg.length);
  return new Blob([out], { type: "image/jpeg" });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.cssText = "position:fixed;left:-9999px;top:0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  ta.remove();
  return ok;
}

export const inWeChat = /MicroMessenger/i.test(navigator.userAgent);
