// Everything a shop owner would edit lives in this file.
// Positions are fractions of the panorama image: u = 0..1 left to right,
// v = 0..1 top to bottom. Open the JPG in any viewer, find the spot, divide.

export const SHOP = {
  name: "TileTour 360",
  tagline: "360° 实景选砖",
  // Shown when someone taps "咨询这款". Replace with real details.
  contact: "电话 / 微信：138-0000-0000（示例号码）",
};

// Floor tiles that can be laid in a scene that has a floor mask.
// `meters` = how many metres of floor one copy of the texture covers.
export const TILES = [
  { id: "original", name: "原始地面", spec: "实拍原图", finish: "", swatch: null },
  { id: "travertine", name: "米黄洞石", spec: "400×800 · 错缝铺", finish: "哑光", tex: "tiles/marble_01.jpg", meters: 1.6, tone: 1.08 },
  { id: "slate", name: "深灰板岩", spec: "600×600", finish: "哑光", tex: "tiles/granite_tile.jpg", meters: 3.0, tone: 1.15 },
  { id: "checker", name: "复古黑白格", spec: "600×600", finish: "柔光", tex: "tiles/floor_tiles_06.jpg", meters: 2.4, tone: 1.1 },
  { id: "diamond", name: "米白菱形铺", spec: "600×600 · 斜铺", finish: "哑光", tex: "tiles/interior_tiles.jpg", meters: 2.55, tone: 1.0 },
];

export const SCENES = {
  living: {
    title: "客厅",
    pano: "panos/living.jpg",
    floor: {
      mask: "panos/living_floor.png",
      cameraHeight: 1.55, // metres, sets the apparent tile size
      yaw: 28, // degrees, turns the tile grid to line up with the walls
    },
    view: { u: 0.62, v: 0.6, fov: 75 },
    hotspots: [
      { type: "go", to: "bedroom", u: 0.341, v: 0.555, label: "去卧室" },
      { type: "go", to: "bathroom", u: 0.4, v: 0.565, label: "去卫生间" },
      { type: "tiles", u: 0.66, v: 0.8, label: "点我换地砖" },
    ],
  },
  bedroom: {
    title: "卧室",
    pano: "panos/bedroom.jpg",
    view: { u: 0.63, v: 0.53, fov: 75 },
    hotspots: [
      { type: "go", to: "living", u: 0.995, v: 0.53, label: "回客厅" },
      {
        type: "info", u: 0.5, v: 0.82,
        title: "暖白釉面砖", spec: "600×600 · 哑光",
        text: "暖白底色带细微石纹，不显脏，卧室客厅通铺都合适。",
      },
    ],
  },
  bathroom: {
    title: "卫生间",
    pano: "panos/bathroom.jpg",
    view: { u: 0.47, v: 0.56, fov: 75 },
    hotspots: [
      { type: "go", to: "living", u: 0.834, v: 0.58, label: "回客厅" },
      {
        type: "info", u: 0.17, v: 0.52,
        title: "灰色岩板墙砖", spec: "300×600 · 哑光",
        text: "淋浴区整面上墙，岩板纹理细腻，水渍不明显，好打理。",
      },
      {
        type: "info", u: 0.44, v: 0.86,
        title: "灰色岩板地砖", spec: "600×1200 · 防滑哑光",
        text: "大规格少缝，和墙砖同系列，干湿区一体铺贴。",
      },
    ],
  },
};

export const START = "living";
