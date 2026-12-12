// Everything a shop owner would edit lives in this file: shop details, rooms and tiles.
// Text fields are { zh, en } pairs.

export const SHOP = {
  name: "TileTour 360",
  tagline: { zh: "臻选瓷砖 · 实景铺贴", en: "Fine tiles, seen in real rooms" },
  // Shown when someone taps the enquiry button. Replace with real details.
  contact: {
    zh: "电话 / 微信：138-0000-0000（示例号码）",
    en: "Phone / WeChat: 138-0000-0000 (sample number)",
  },
};

// Room groups shown in the room gallery
export const GROUPS = [
  { id: "living", name: { zh: "客餐厅", en: "Living & dining" } },
  { id: "bed", name: { zh: "卧室", en: "Bedrooms" } },
  { id: "bath", name: { zh: "卫浴", en: "Bathrooms" } },
  { id: "hall", name: { zh: "大宅门厅", en: "Grand halls" } },
  { id: "shell", name: { zh: "毛坯新房", en: "Bare shells" } },
];

// pano: 2:1 panorama; mask + room json come from tools/precompute.mjs
// view: where the camera looks first (u, v = fractions across / down the panorama)
const room = (id, group, zh, en, styleZh, styleEn, view) => ({
  id, group, title: { zh, en }, style: { zh: styleZh, en: styleEn },
  pano: `panos/${id}.jpg`, mask: `panos/${id}.mask.png`, room: `panos/${id}.room.json`, view,
});

export const ROOMS = [
  room("cayley_interior", "living", "海景客厅", "Sea-view lounge", "现代轻奢", "Modern luxe", { u: 0.47, v: 0.6 }),
  room("brown_photostudio_04", "living", "白色大平层", "White loft", "极简", "Minimal", { u: 0.5, v: 0.6 }),
  room("kiara_interior", "living", "开放式餐厨", "Open kitchen & dining", "地中海", "Mediterranean", { u: 0.5, v: 0.6 }),
  room("living", "living", "阳光客厅", "Sunny living room", "简约", "Simple", { u: 0.62, v: 0.6 }),
  room("hotel_room", "bed", "酒店式套房", "Hotel suite", "现代轻奢", "Modern luxe", { u: 0.3, v: 0.6 }),
  room("bedroom", "bed", "海景卧室", "Sea-view bedroom", "度假风", "Resort", { u: 0.63, v: 0.56 }),
  room("en_suite", "bath", "主卫套间", "En-suite bathroom", "经典", "Classic", { u: 0.5, v: 0.6 }),
  room("bathroom", "bath", "斜顶卫浴", "Attic bathroom", "现代", "Modern", { u: 0.47, v: 0.58 }),
  room("entrance_hall", "hall", "欧式门厅", "European entrance hall", "古典", "Classical", { u: 0.5, v: 0.6 }),
  room("photo_studio_london_hall", "hall", "法式公寓", "French apartment", "法式", "French", { u: 0.5, v: 0.6 }),
  room("small_empty_house", "shell", "清水新房", "Empty new home", "待装修", "Unfinished", { u: 0.5, v: 0.6 }),
];

export const START = "cayley_interior";

// ---------------------------------------------------------------- tiles
// surface: floor | wall | both
// finish: matte 哑光 | satin 柔光 | polished 抛光 | glossy 亮光
// mat + matMeters: stone material and how many metres one image of it covers
// size: [width, height] in mm, layout: grid | stagger | diagonal
const t = (id, surface, zh, en, mat, size, finish, extra = {}) => ({
  id, surface, name: { zh, en }, mat: `materials/${mat}.jpg`, thumb: `materials/thumbs/${mat}.jpg`,
  mat4k: extra.hd ? `materials/${mat}.4k.jpg` : null,
  size, finish, layout: "grid", matMeters: 1.2, grout: { mm: 1.5, color: "#d9d4ca" }, jitter: 0.015, ...extra,
});
// real stone photographs (CC0, ambientCG), with a 4K version for big screens
const stone = (series) => ({ hd: true, jitter: 0.006, series });
const ITALIAN = { zh: "意式大理石", en: "Italian marble" }, NATURAL = { zh: "天然大理石", en: "Natural marble" };

export const TILES = [
  t("calacatta", "both", "雅士白", "Calacatta", "calacatta", [900, 1800], "polished", { ...stone(ITALIAN), matMeters: 2.4, grout: { mm: 1.2, color: "#e2ded6" } }),
  t("portoro", "both", "黑金花", "Portoro Gold", "portoro", [800, 800], "polished", { ...stone(ITALIAN), matMeters: 2.0, grout: { mm: 1.2, color: "#2b2723" } }),
  t("jazzwhite", "both", "爵士白", "Jazz White", "jazzwhite", [750, 1500], "satin", { ...stone(NATURAL), matMeters: 1.6, grout: { mm: 1.5, color: "#dcdad5" } }),
  t("verde", "both", "大花绿", "Verde Guatemala", "verde", [600, 600], "polished", { ...stone(NATURAL), matMeters: 1.8, grout: { mm: 1.5, color: "#cfd6cf" } }),
  t("nero", "both", "黑白根", "Nero Marquina", "nero", [600, 1200], "polished", { ...stone(NATURAL), matMeters: 2.0, grout: { mm: 1.5, color: "#2a2a2c" } }),
  t("emperador", "both", "深啡网", "Emperador Dark", "emperador", [800, 800], "polished", { ...stone(NATURAL), matMeters: 1.8, grout: { mm: 1.2, color: "#4a3a2e" } }),
  t("beige", "floor", "莎安娜米黄", "Sahara Beige", "beige", [800, 800], "polished", { ...stone(NATURAL), layout: "diagonal", matMeters: 1.8, grout: { mm: 1.5, color: "#e3d6bd" } }),
  t("travertine", "both", "米白洞石", "Travertine", "travertine", [600, 1200], "satin", { ...stone(NATURAL), layout: "stagger", matMeters: 1.6, grout: { mm: 2, color: "#e2d9c6" } }),
  t("cream", "both", "奶油白", "Crema", "cream", [600, 1200], "matte", { ...stone({ zh: "奶油风", en: "Cream collection" }), layout: "stagger", matMeters: 1.6, grout: { mm: 2, color: "#dccfb8" } }),
  t("greystone", "both", "岩板灰", "Grey slab", "greystone", [1200, 2400], "matte", { ...stone({ zh: "岩板", en: "Porcelain slab" }), matMeters: 2.4, grout: { mm: 1, color: "#9a9894" } }),
  t("terrazzo", "floor", "水磨石", "Terrazzo", "terrazzo", [600, 600], "satin", { matMeters: 0.9, grout: { mm: 2, color: "#d8d2c6" }, series: { zh: "现代", en: "Modern" } }),
  t("oak", "floor", "原木纹", "Natural oak plank", "oak", [1200, 200], "matte", { layout: "stagger", matMeters: 1.4, grout: { mm: 1.2, color: "#5b4632" }, jitter: 0.06, series: { zh: "木纹砖", en: "Wood-look" } }),
  {
    id: "checker", surface: "floor", name: { zh: "复古棋盘格", en: "Retro checkerboard" }, size: [600, 600], finish: "satin",
    sheet: "tiles/floor_tiles_06.jpg", sheetMeters: [2.4, 2.4], thumb: "tiles/floor_tiles_06.jpg", series: { zh: "复古", en: "Vintage" },
  },
  // wall tiles
  t("subway", "wall", "白色地铁砖", "White subway", "glaze_white", [300, 75], "glossy", { layout: "stagger", matMeters: 0.6, grout: { mm: 2, color: "#e6e3dd" }, jitter: 0.02, series: { zh: "釉面墙砖", en: "Glazed wall tile" } }),
  t("zellige", "wall", "祖母绿小方砖", "Emerald zellige", "glaze_green", [100, 100], "glossy", { matMeters: 0.5, grout: { mm: 2, color: "#d6d1c4" }, jitter: 0.08, series: { zh: "手工釉面", en: "Hand-glazed" } }),
  t("indigo", "wall", "靛蓝小方砖", "Indigo zellige", "glaze_blue", [100, 100], "glossy", { matMeters: 0.5, grout: { mm: 2, color: "#d6d1c4" }, jitter: 0.08, series: { zh: "手工釉面", en: "Hand-glazed" } }),
  t("greymatte", "wall", "微水泥灰", "Micro-cement grey", "matte_grey", [600, 1200], "matte", { matMeters: 1.2, grout: { mm: 1.5, color: "#8f8e8a" }, series: { zh: "现代", en: "Modern" } }),
];

// ---------------------------------------------------------------- materials list & quote
// SAMPLE retail prices in yuan per square metre, only so the quote shows something. The shop owner should
// put real prices here; a visitor can also type their own in the quote sheet (kept on their phone only).
export const PRICES = {
  calacatta: 268, portoro: 228, jazzwhite: 198, verde: 168, nero: 188, emperador: 178, beige: 158, travertine: 138,
  cream: 118, greystone: 298, terrazzo: 128, oak: 98, checker: 108, subway: 88, zellige: 168, indigo: 168, greymatte: 118,
};
export const QUOTE = {
  loss: 5, // % for breakage and cuts on a straight lay; staggered and diagonal lays add more (below)
  layoutLoss: { grid: 0, stagger: 2, diagonal: 5 },
  mineDefault: 120, // yuan / m² for a tile someone photographed themselves
  skirting: 22, // yuan per metre (strips cut from the floor tile)
  adhesive: 55, // yuan per 20 kg bag of tile adhesive
  grout: 65, // yuan per tube of two-part grout
  // pieces per box by size (mm); anything else is sold by the piece
  box: { "300x300": 11, "300x600": 8, "600x600": 4, "800x800": 3, "600x1200": 2, "750x1500": 2, "900x1800": 2, "1200x2400": 1, "1200x200": 6, "300x75": 44, "100x100": 100 },
};

export const FINISH = {
  matte: { gloss: 0, zh: "哑光", en: "Matte" },
  satin: { gloss: 0.2, zh: "柔光", en: "Satin" },
  polished: { gloss: 0.46, zh: "抛光", en: "Polished" },
  glossy: { gloss: 0.38, zh: "亮光", en: "Glossy" },
};
export const LAYOUT = {
  grid: { zh: "直铺", en: "Straight" },
  stagger: { zh: "错缝", en: "Staggered" },
  diagonal: { zh: "斜铺", en: "Diagonal" },
};
