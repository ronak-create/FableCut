/* Which layout fits this screen: phone, tablet or desktop.

   Decided here and nowhere else, from the space and the kind of input (never
   from the browser's name), and written as one attribute on the root element
   that style sheets and scripts both read:

     <html data-layout="phone portrait">     phone, held upright
     <html data-layout="phone landscape">    phone on its side, or a very short window
     <html data-layout="tablet portrait">    one side panel at a time
     <html data-layout="desktop landscape">  the three-column editor

   Match a word with [data-layout~="phone"]. A `fablecut:layout` event on
   window follows every change. Nothing that draws or exports reads this. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FableCutLayout = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MODES = ["phone", "tablet", "desktop"];
  const KEY = "fablecut-layout";      // the manual choice, per browser
  const DESKTOP_W = 1100;             // with a mouse: at and above this, always today's layout
  const DESKTOP_W_TOUCH = 1400;       // finger first: an iPad Pro on its side (1366) is still a tablet
  const PHONE_W = 700;
  const PHONE_H = 480;                // a phone on its side is wide but short

  /** w, h: the window in CSS px. coarse: the main pointer is a finger. override: a mode, or null for auto. */
  function pick({ w, h, coarse = false, override = null }) {
    const landscape = w > h;
    if (MODES.includes(override)) return { mode: override, landscape };
    if (w >= (coarse ? DESKTOP_W_TOUCH : DESKTOP_W)) return { mode: "desktop", landscape };
    if (w < PHONE_W || h < PHONE_H) return { mode: "phone", landscape };
    return { mode: "tablet", landscape };
  }
  const attr = (r) => `${r.mode} ${r.landscape ? "landscape" : "portrait"}`;

  const api = { MODES, pick, attr, mode: "desktop", landscape: true, override: null, set: () => { }, update: () => { } };
  if (typeof window === "undefined" || typeof document === "undefined") return api;

  const coarse = window.matchMedia("(pointer: coarse)");
  try { const v = localStorage.getItem(KEY); if (MODES.includes(v)) api.override = v; } catch { }

  const typing = () => {
    const el = document.activeElement;
    return !!el && (el.tagName === "TEXTAREA" || el.isContentEditable ||
      (el.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "color", "file"].includes(el.type)));
  };
  let lastW = 0;
  api.update = () => {
    const w = window.innerWidth, h = window.innerHeight;
    // some browsers shrink the window for the on-screen keyboard: that is not a rotation
    if (w === lastW && typing() && coarse.matches) return;
    lastW = w;
    const r = pick({ w, h, coarse: coarse.matches, override: api.override });
    const next = attr(r), was = document.documentElement.dataset.layout;
    api.mode = r.mode; api.landscape = r.landscape;
    if (next === was) return;
    document.documentElement.dataset.layout = next;
    window.dispatchEvent(new CustomEvent("fablecut:layout", { detail: { from: was || null, to: next } }));
  };
  /** Choose by hand (null: back to automatic). Remembered in this browser. */
  api.set = (mode) => {
    api.override = MODES.includes(mode) ? mode : null;
    try { if (api.override) localStorage.setItem(KEY, api.override); else localStorage.removeItem(KEY); } catch { }
    api.update();
  };
  window.addEventListener("resize", api.update);
  document.addEventListener("focusout", () => setTimeout(api.update, 60));   // a rotation while the keyboard was up
  coarse.addEventListener("change", api.update);
  api.update();
  return api;
});
