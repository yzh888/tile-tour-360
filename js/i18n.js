// UI text in both languages. Content text (tiles, rooms, hotspots) is in scenes.js.
const STRINGS = {
  zh: {
    gyro: "陀螺仪：转动手机看四周",
    spin: "自动旋转",
    full: "全屏",
    lang: "Switch to English",
    tilesHead: "换地砖",
    compare: "按住看原图",
    ask: "咨询",
    askThis: "咨询这款",
    close: "关闭",
    hint: "拖动屏幕看四周 · 双指或滚轮缩放",
    loading: "加载实景…",
    loadFail: "加载失败，请刷新重试",
    gyroDenied: "没有获得陀螺仪权限",
    gyroNone: "这台设备没有陀螺仪，拖动屏幕也能看",
    noFull: "这个浏览器不支持全屏",
    docTitle: "TileTour 360 · 360° 实景选砖",
  },
  en: {
    gyro: "Gyroscope: move your phone to look around",
    spin: "Auto-rotate",
    full: "Full screen",
    lang: "切换到中文",
    tilesHead: "Tiles",
    compare: "Hold: before",
    ask: "Ask",
    askThis: "Ask about this tile",
    close: "Close",
    hint: "Drag to look around · pinch or scroll to zoom",
    loading: "Loading room…",
    loadFail: "Couldn't load. Please refresh.",
    gyroDenied: "Gyroscope permission was not granted",
    gyroNone: "No gyroscope on this device. Dragging works too.",
    noFull: "This browser can't go full screen",
    docTitle: "TileTour 360 · Tiles in real rooms, 360°",
  },
};

const saved = localStorage.getItem("tt-lang");
const fromUrl = new URLSearchParams(location.search).get("lang");
export let lang = ["zh", "en"].includes(fromUrl) ? fromUrl
  : ["zh", "en"].includes(saved) ? saved
  : /^zh/i.test(navigator.language) ? "zh" : "en";

export const t = (key) => STRINGS[lang][key] ?? key;
// a { zh, en } pair from scenes.js, or a plain string
export const L = (v) => (v && typeof v === "object" ? v[lang] ?? v.zh ?? v.en : v ?? "");

export function setLang(next) {
  lang = next;
  localStorage.setItem("tt-lang", next);
  applyStatic();
}

// fill every element marked data-i18n / data-i18n-title
export function applyStatic() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t("docTitle");
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute("aria-label", t(el.dataset.i18nTitle));
  });
}
