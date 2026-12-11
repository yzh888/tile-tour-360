// UI text in both languages. Content text (rooms, tiles) is in catalog.js.
const STRINGS = {
  zh: {
    docTitle: "TileTour 360 · 臻选瓷砖 实景铺贴",
    heroKicker: "360° 实景选砖",
    heroTitle: "所见，即所铺",
    heroText: "逛 11 个实景样板间，或上传一张你家的照片，地面墙面一键换砖。",
    explore: "进入样板间",
    tryMine: "上传我家照片",
    heroNote: "支持普通照片和 360° 全景照片 · 照片只在你的设备上处理，不会上传",
    rooms: "样板间",
    roomsTitle: "选择空间",
    myRoom: "我家",
    uploadRoom: "上传我家照片",
    uploadRoomSub: "普通照片或 360° 全景",
    floor: "地面",
    wall: "墙面",
    original: "原样",
    originalSub: "实拍原貌",
    addTile: "拍照添加",
    addTileSub: "用你手上的砖",
    compare: "按住对比",
    ask: "咨询",
    save: "保存效果图",
    saveHint: "长按图片保存，或点击下载",
    download: "下载",
    close: "关闭",
    adjust: "调整",
    tilt: "镜头俯仰",
    scale: "空间比例",
    fix: "修正区域",
    fixHint: "在照片上涂抹，标出哪里是地面、哪里是墙面",
    brushFloor: "地面",
    brushWall: "墙面",
    brushErase: "擦除",
    brushSize: "笔刷",
    undo: "撤销",
    done: "完成",
    analysing: "正在识别地面和墙面…",
    downloading: "首次使用，正在下载识别模型（约 29 MB）",
    analyseFail: "识别失败，请换一张照片试试",
    nothingFound: "没找到地面或墙面，可以点「调整 → 修正区域」手动涂抹",
    noWalls: "这个空间没识别出墙面",
    addTileTitle: "添加我的瓷砖",
    tileTip: "正对瓷砖拍，让一块砖占满画面，光线均匀效果最好",
    tileName: "名称",
    tileSize: "规格 (mm)",
    tileUse: "用于",
    useBoth: "地面和墙面",
    tileFinish: "表面",
    tileLayout: "铺法",
    tileGrout: "缝色",
    groutLight: "浅色",
    groutDark: "深色",
    layIt: "铺上看看",
    cancel: "取消",
    myTile: "我的瓷砖",
    removeTile: "删除",
    gyro: "陀螺仪：转动手机看四周",
    spin: "自动旋转",
    full: "全屏",
    lang: "Switch to English",
    hint: "拖动看四周 · 双指或滚轮缩放",
    hintPhoto: "双指或滚轮放大 · 拖动移动",
    loading: "加载实景…",
    loadFail: "加载失败，请刷新重试",
    gyroDenied: "没有获得陀螺仪权限",
    gyroNone: "这台设备没有陀螺仪，拖动屏幕也能看",
    noFull: "这个浏览器不支持全屏",
    rooms11: "个空间",
  },
  en: {
    docTitle: "TileTour 360 · Fine tiles, seen in real rooms",
    heroKicker: "360° tile showroom",
    heroTitle: "See it laid before you buy",
    heroText: "Walk through 11 real showrooms, or upload a photo of your own room and swap the floor and wall tiles in one tap.",
    explore: "Explore showrooms",
    tryMine: "Try it in my room",
    heroNote: "Works with normal photos and 360° panoramas · your photo is processed on your device and never uploaded",
    rooms: "Rooms",
    roomsTitle: "Choose a space",
    myRoom: "My room",
    uploadRoom: "Upload my room",
    uploadRoomSub: "Photo or 360° panorama",
    floor: "Floor",
    wall: "Walls",
    original: "As is",
    originalSub: "As photographed",
    addTile: "Add from photo",
    addTileSub: "Use a tile you have",
    compare: "Hold: before",
    ask: "Enquire",
    save: "Save image",
    saveHint: "Long-press the image to save it, or tap Download",
    download: "Download",
    close: "Close",
    adjust: "Adjust",
    tilt: "Camera tilt",
    scale: "Room scale",
    fix: "Fix areas",
    fixHint: "Paint on the photo to mark what is floor and what is wall",
    brushFloor: "Floor",
    brushWall: "Wall",
    brushErase: "Erase",
    brushSize: "Brush",
    undo: "Undo",
    done: "Done",
    analysing: "Finding the floor and walls…",
    downloading: "First time only: downloading the recognition model (about 29 MB)",
    analyseFail: "Couldn't read this photo. Try another one.",
    nothingFound: "No floor or wall found. Use Adjust → Fix areas to paint them in.",
    noWalls: "No walls were found in this space",
    addTileTitle: "Add my tile",
    tileTip: "Shoot one tile straight on so it fills the frame, in even light",
    tileName: "Name",
    tileSize: "Size (mm)",
    tileUse: "Use on",
    useBoth: "Floor and walls",
    tileFinish: "Finish",
    tileLayout: "Layout",
    tileGrout: "Grout",
    groutLight: "Light",
    groutDark: "Dark",
    layIt: "Lay it",
    cancel: "Cancel",
    myTile: "My tile",
    removeTile: "Remove",
    gyro: "Gyroscope: move your phone to look around",
    spin: "Auto-rotate",
    full: "Full screen",
    lang: "切换到中文",
    hint: "Drag to look around · pinch or scroll to zoom",
    hintPhoto: "Pinch or scroll to zoom · drag to move",
    loading: "Loading room…",
    loadFail: "Couldn't load. Please refresh.",
    gyroDenied: "Gyroscope permission was not granted",
    gyroNone: "No gyroscope on this device. Dragging works too.",
    noFull: "This browser can't go full screen",
    rooms11: "spaces",
  },
};

const saved = localStorage.getItem("tt-lang");
const fromUrl = new URLSearchParams(location.search).get("lang");
export let lang = ["zh", "en"].includes(fromUrl) ? fromUrl
  : ["zh", "en"].includes(saved) ? saved
  : /^zh/i.test(navigator.language) ? "zh" : "en";

export const t = (key) => STRINGS[lang][key] ?? key;
// a { zh, en } pair from catalog.js, or a plain string
export const L = (v) => (v && typeof v === "object" ? v[lang] ?? v.zh ?? v.en : v ?? "");

export function setLang(next) {
  lang = next;
  localStorage.setItem("tt-lang", next);
  applyStatic();
}

// fill every element marked data-i18n / data-i18n-title / data-i18n-ph
export function applyStatic() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t("docTitle");
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", t(el.dataset.i18nTitle));
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
}
