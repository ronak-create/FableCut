/* Rolling numbers ({count}) and the word-appear animation: the drawing code
   sliced out of app.js and run against a canvas that records what it paints,
   and the props through the agent path. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, makeDataDir, readProject, startMcp } = require("./helpers");

const SRC = fs.readFileSync(path.join(ROOT, "app.js"), "utf8").replace(/\r\n/g, "\n");
const Motion = require("../motion.js");

function slice(startMarker, endMarker) {
  const a = SRC.indexOf(startMarker), b = SRC.indexOf(endMarker, a);
  assert.ok(a >= 0, `start marker not found: ${startMarker}`);
  assert.ok(b > a, `end marker not found after it: ${endMarker}`);
  return SRC.slice(a, b);
}
const lift = (re) => {
  const m = re.exec(SRC);
  assert.ok(m, `literal not found: ${re}`);
  return new Function(`return (${m[1]});`)();
};
const DEFAULT_PROPS = lift(/const DEFAULT_PROPS = (\{[\s\S]*?\n\});/);
const ANIMATABLE = lift(/const ANIMATABLE = (\[[\s\S]*?\]);/);
const TEXT_ANIMS = lift(/const TEXT_ANIMS = (\[[\s\S]*?\]);/);
const EASE = lift(/const EASE = (\{[\s\S]*?\n\});/);

/* A 2D context that remembers each fillText with its alpha and scale. Every
   character is 10 px wide, so positions are easy to reason about. */
function recorder() {
  const out = [], stack = [];
  let st = { globalAlpha: 1, x: 0, y: 0, s: 1 };
  const ctx = {
    out,
    save() { stack.push({ ...st }); }, restore() { st = stack.pop(); },
    translate(x, y) { st.x += x * st.s; st.y += y * st.s; }, scale(s) { st.s *= s; },
    measureText: (s) => ({ width: [...String(s)].length * 10 }),
    fillText(text, x, y) { out.push({ text, x: st.x + x * st.s, y: st.y + y * st.s, alpha: st.globalAlpha, scale: st.s }); },
    createLinearGradient: () => ({ addColorStop() {} }),
    get globalAlpha() { return st.globalAlpha; }, set globalAlpha(v) { st.globalAlpha = v; },
  };
  for (const k of ["strokeText", "rotate", "transform", "beginPath", "rect", "roundRect", "clip", "fill"]) ctx[k] = () => {};
  return ctx;
}

const TEXT_CODE = slice("function clipTextPath(", "function textPathSectionHtml(").replace(/const textPathNorm[^\n]*\n/, "")
  + slice("const TEXT_SEG_CACHE_MAX", "/* ═══════════════════════════ FONTS");
const HELPERS = slice("function lineDirections(", "const TEXT_SEG_CACHE_MAX");

/** Paint a title at `local` seconds into its clip; the words / glyphs painted, in order. */
function draw(props, local, duration = 3) {
  const ctx2d = recorder();
  const p = { ...DEFAULT_PROPS, textShadow: 0, ...props };
  const c = { id: "c", kind: "text", start: 0, duration, props: p };
  new Function("ctx2d", "project", "clamp", "EASE", "TEXT_ANIMS", "FONT_CUT_DEFAULT", "ensureFont", "Motion", "textPathNorm", "detectTextDirection", "c", "p", "local",
    `${HELPERS}\n${TEXT_CODE}\ndrawText(c, p, local);`)(
    ctx2d, { width: 1080, height: 1920 }, (v, a, b) => Math.min(b, Math.max(a, v)), EASE, TEXT_ANIMS, [], () => {}, Motion, new WeakMap(), () => "ltr", c, p, local);
  return ctx2d.out;
}
const words = (...a) => draw(...a).map((q) => q.text);

test("{count} prints the number, rounded and grouped as asked", () => {
  const say = (props) => words({ text: "{count}", ...props })[0];
  assert.equal(say({ count: 1896 }), "1896");
  assert.equal(say({ count: 1896.4 }), "1896", "whole numbers by default, so a roll never shows decimals");
  assert.equal(say({ count: 1234567, countSeparator: "," }), "1,234,567");
  assert.equal(say({ count: 999, countSeparator: "," }), "999");
  assert.equal(say({ count: 1234567.891, countSeparator: ",", countDecimals: 2 }), "1,234,567.89");
  assert.equal(say({ count: 1234.5, countSeparator: ".", countDecimals: 1 }), "1.234,5", "with . for thousands the decimal mark is a comma");
  assert.equal(say({ count: -1500, countSeparator: "," }), "-1,500");
  assert.equal(say({ count: -0.3 }), "0", "no -0 on the way through zero");
  assert.equal(say({ count: -0.3, countDecimals: 1 }), "-0.3");
  assert.equal(say({}), "0");
  assert.equal(say({ count: "x", countDecimals: 99, countSeparator: "?" }), "0.000000", "a hand-edited project can't break the frame");
});

test("{count} keeps the text around it, every time it appears", () => {
  assert.deepEqual(words({ text: "${count}M", count: 4.2, countDecimals: 1 }), ["$4.2M"]);
  assert.deepEqual(words({ text: "{count} of {count}\nup {count}%", count: 7 }), ["7 of 7", "up 7%"]);
  assert.deepEqual(words({ text: "take {count}", count: 3, uppercase: true }), ["TAKE 3"]);
  assert.deepEqual(words({ text: "{counts} {Count}", count: 3 }), ["{counts} {Count}"], "only the exact token");
  assert.deepEqual(words({ text: "in {count} days", count: 1200, countSeparator: ",", textAnim: "word-pop", wordRate: 0.1 }, 2), ["in", "1,200", "days"], "one word to the word animations");
});

test("{count} on a path", () => {
  const textPath = { type: "line", x1: -300, y1: 0, x2: 300, y2: 0 };
  assert.equal(words({ text: "{count}", count: 1896, textPath }).join(""), "1896");
});

test("count is animatable and off by default", () => {
  assert.ok(ANIMATABLE.includes("count"));
  assert.equal(DEFAULT_PROPS.count, 0);
  assert.deepEqual(require("../project-ops.js").PROP_DEFAULTS.countSeparator, DEFAULT_PROPS.countSeparator);
});

test("a saved preset carries the roll", () => {
  const T = require("../templates.js");
  const c = { id: "a", kind: "text", start: 0, duration: 3, props: { text: "{count}", count: 100 },
    keyframes: { count: [{ t: 0, v: 0 }, { t: 1, v: 100, ease: "ease-out" }] } };
  const p = T.presetFromClip(c, { name: "Count up", anchor: "in", from: 0, to: 1 });
  assert.deepEqual(p.keys.count, [{ t: 0, v: -100 }, { t: 1, v: 0, ease: "ease-out" }], "relative to where it lands, like every channel");
});

test("word-appear: each word is there from its start, whole and in place", () => {
  const p = { text: "keep rolling now", textAnim: "word-appear", wordRate: 0.5 };
  assert.deepEqual(words(p, 0), ["keep"], "the first word is on the clip's first frame");
  assert.deepEqual(words(p, 0.49), ["keep"]);
  assert.deepEqual(words(p, 0.5), ["keep", "rolling"]);
  assert.deepEqual(words(p, 1), ["keep", "rolling", "now"]);
  const still = draw({ ...p, textAnim: "none" }, 0), at = (t) => draw(p, t);
  assert.equal(still[0].text, "keep rolling now");
  for (const q of [...at(0), ...at(0.5), ...at(0.51), ...at(1)]) {
    assert.equal(q.scale, 1); assert.equal(q.alpha, 1); assert.equal(q.y, still[0].y);
  }
  assert.equal(at(0.5)[0].x, at(1)[0].x, "earlier words don't move when the next comes in");
});

test("word-appear follows wordTimes, and a frame a hair early isn't a frame late", () => {
  const p = { text: "so it jams", textAnim: "word-appear", wordTimes: [[0, 0.2], [0.667, 0.9], [1.2, 1.5]] };
  assert.deepEqual(words(p, 0.6), ["so"]);
  assert.deepEqual(words(p, 20 / 30), ["so", "it"], "0.667 was rounded from frame 20 at 30 fps");
  assert.deepEqual(words(p, 19 / 30), ["so"]);
  assert.deepEqual(words(p, 1.2), ["so", "it", "jams"]);
});

test("word-appear on a path", () => {
  const p = { text: "ab cd", textAnim: "word-appear", wordRate: 0.5, textPath: { type: "line", x1: -300, y1: 0, x2: 300, y2: 0 } };
  assert.equal(words(p, 0).join(""), "ab");
  assert.equal(words(p, 0.5).join(""), "abcd");
});

test("agent: count is set, keyed and shown; bad values are refused", async (t) => {
  const dir = makeDataDir(t, { name: "Count", width: 1080, height: 1920, fps: 30, revision: 1, media: [], clips: [] });
  const mcp = startMcp(t, dir);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  const patch = (...ops) => mcp.callTool("fablecut_patch_project", { ops });
  const clip = (id) => readProject(dir).clips.find((c) => c.id === id);

  let r = await patch({ op: "addClip", clip: { id: "c_n", kind: "text", track: "V1", start: 0, duration: 3,
    props: { text: "{count}", count: 1896, countSeparator: ",", countDecimals: 1, textAnim: "word-appear" },
    keyframes: { count: [{ t: 0, v: 2026 }, { t: 1.2, v: 1896, ease: "ease-out" }] } } });
  assert.equal(r.isError, false, r.text);
  assert.equal(clip("c_n").props.count, 1896);
  assert.deepEqual(clip("c_n").keyframes.count.map((k) => k.v), [2026, 1896]);

  r = await mcp.callTool("fablecut_get_project", { compact: true });
  assert.match(r.text, /countSeparator/, "a set prop shows in the compact view");

  for (const [props, why] of [
    [{ count: "1896" }, /props\.count is a number/],
    [{ countDecimals: 1.5 }, /props\.countDecimals is a whole number 0…6/],
    [{ countDecimals: 7 }, /props\.countDecimals/],
    [{ countSeparator: " " }, /props\.countSeparator is "" \| "," \| "\."/],
  ]) {
    r = await patch({ op: "updateClip", id: "c_n", set: { props } });
    assert.match(r.text, why);
  }
  assert.equal(clip("c_n").props.count, 1896, "a refused patch saves nothing");
  assert.equal(clip("c_n").props.countDecimals, 1);
});
