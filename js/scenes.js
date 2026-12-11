// Everything a shop owner would edit lives in this file.
// Positions are fractions of the panorama image: u = 0..1 left to right,
// v = 0..1 top to bottom. Open the JPG in any viewer, find the spot, divide.
// Text fields are { zh, en } pairs; a plain string is shown in both languages.

export const SHOP = {
  name: "TileTour 360",
  tagline: { zh: "360° 实景选砖", en: "Tiles in real rooms, 360°" },
  // Shown when someone taps "咨询这款 / Ask about this". Replace with real details.
  contact: {
    zh: "电话 / 微信：138-0000-0000（示例号码）",
    en: "Phone / WeChat: 138-0000-0000 (sample number)",
  },
};

// Floor tiles that can be laid in a scene that has a floor mask.
// `meters` = how many metres of floor one copy of the texture covers.
export const TILES = [
  { id: "original", name: { zh: "原始地面", en: "Original floor" }, spec: { zh: "实拍原图", en: "As photographed" }, swatch: null },
  {
    id: "travertine", name: { zh: "米黄洞石", en: "Beige travertine" },
    spec: { zh: "400×800 · 错缝铺 · 哑光", en: "400×800 · staggered · matte" },
    tex: "tiles/marble_01.jpg", meters: 1.6, tone: 1.08,
  },
  {
    id: "slate", name: { zh: "深灰板岩", en: "Dark grey slate" },
    spec: { zh: "600×600 · 哑光", en: "600×600 · matte" },
    tex: "tiles/granite_tile.jpg", meters: 3.0, tone: 1.15,
  },
  {
    id: "checker", name: { zh: "复古黑白格", en: "Retro checkerboard" },
    spec: { zh: "600×600 · 柔光", en: "600×600 · satin" },
    tex: "tiles/floor_tiles_06.jpg", meters: 2.4, tone: 1.1,
  },
  {
    id: "diamond", name: { zh: "米白菱形铺", en: "Ivory diamond lay" },
    spec: { zh: "600×600 · 斜铺 · 哑光", en: "600×600 · diagonal · matte" },
    tex: "tiles/interior_tiles.jpg", meters: 2.55, tone: 1.0,
  },
];

export const SCENES = {
  living: {
    title: { zh: "客厅", en: "Living room" },
    pano: "panos/living.jpg",
    floor: {
      mask: "panos/living_floor.png",
      cameraHeight: 1.55, // metres, sets the apparent tile size
      yaw: 28, // degrees, turns the tile grid to line up with the walls
    },
    view: { u: 0.62, v: 0.6, fov: 75 },
    hotspots: [
      { type: "go", to: "bedroom", u: 0.341, v: 0.555, label: { zh: "去卧室", en: "Bedroom" } },
      { type: "go", to: "bathroom", u: 0.4, v: 0.565, label: { zh: "去卫生间", en: "Bathroom" } },
      { type: "tiles", u: 0.66, v: 0.8, label: { zh: "点我换地砖", en: "Try other tiles" } },
    ],
  },
  bedroom: {
    title: { zh: "卧室", en: "Bedroom" },
    pano: "panos/bedroom.jpg",
    view: { u: 0.63, v: 0.53, fov: 75 },
    hotspots: [
      { type: "go", to: "living", u: 0.995, v: 0.53, label: { zh: "回客厅", en: "Living room" } },
      {
        type: "info", u: 0.5, v: 0.82,
        title: { zh: "暖白釉面砖", en: "Warm white glazed tile" },
        spec: { zh: "600×600 · 哑光", en: "600×600 · matte" },
        text: {
          zh: "暖白底色带细微石纹，不显脏，卧室客厅通铺都合适。",
          en: "Warm white with a faint stone vein. Hides everyday dirt and works right through bedroom and living room.",
        },
      },
    ],
  },
  bathroom: {
    title: { zh: "卫生间", en: "Bathroom" },
    pano: "panos/bathroom.jpg",
    view: { u: 0.47, v: 0.56, fov: 75 },
    hotspots: [
      { type: "go", to: "living", u: 0.834, v: 0.58, label: { zh: "回客厅", en: "Living room" } },
      {
        type: "info", u: 0.17, v: 0.52,
        title: { zh: "灰色岩板墙砖", en: "Grey stone-look wall tile" },
        spec: { zh: "300×600 · 哑光", en: "300×600 · matte" },
        text: {
          zh: "淋浴区整面上墙，岩板纹理细腻，水渍不明显，好打理。",
          en: "Covers the whole shower wall. The fine stone texture hides water marks and wipes clean easily.",
        },
      },
      {
        type: "info", u: 0.44, v: 0.86,
        title: { zh: "灰色岩板地砖", en: "Grey stone-look floor tile" },
        spec: { zh: "600×1200 · 防滑哑光", en: "600×1200 · anti-slip matte" },
        text: {
          zh: "大规格少缝，和墙砖同系列，干湿区一体铺贴。",
          en: "Large format with few grout lines, from the same series as the wall tile, laid across wet and dry zones alike.",
        },
      },
    ],
  },
};

export const START = "living";
