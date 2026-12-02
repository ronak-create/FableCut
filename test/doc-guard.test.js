/* doc-guard.js: markup characters never reach the places where a project holds
   a word (ids, kinds, colours, option names); written text is left alone. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { clean } = require("../doc-guard.js");
const { ROOT } = require("./helpers");

const BAD = "\"'><img src=x onerror=alert(1)>";

test("a well-formed project comes through unchanged", () => {
  const doc = {
    name: "Tom & Jerry's \"best\" <3", background: "#000000", tracks: [{ id: "V1", kind: "video" }], disabledTracks: ["V1"],
    media: [{ id: "m_1", name: "it's <a> clip.mp4", kind: "video", src: "/media/it's%20a%20clip.mp4", tags: ["a&b"] }],
    clips: [{ id: "c_1", mediaId: "m_1", kind: "text", track: "V1", start: 0, duration: 2, props: { text: "5 > 3 & \"quoted\"", color: "#ffcc00", bgColor: "rgba(0, 0, 0, .5)", strokeColor: "hsl(210deg 50% 40%)", glowColor: "", font: "L'Avenir" },
      keyframes: { opacity: [{ t: 0, v: 1, ease: "ease-in-out" }] } }],
    markers: [{ t: 1, label: "it's <here>", color: "red" }],
  };
  const before = JSON.parse(JSON.stringify(doc));
  assert.deepEqual(clean(doc), before);
});

test("settings that only look like colours are kept (delivery colour tags), and so are fonts with an apostrophe", () => {
  const doc = { outputs: [{ id: "o1", color: "bt709", pixFmt: "yuv420p", filename: "{name}_\"cut\"" }], delivery: { color: "bt2020-pq" }, clips: [{ id: "c", props: { font: "L'Avenir", fontCutSet: ["Anton"] } }] };
  const before = JSON.parse(JSON.stringify(doc));
  assert.deepEqual(clean(doc), before);
});

test("text where a number belongs loses its markup; a size becomes the number it starts with", () => {
  const doc = clean({ width: "1920" + BAD, height: "tall" + BAD, clips: [{ id: "c", props: { cropL: "5" + BAD, boxW: "400" + BAD }, transitionIn: { type: "fade", duration: "1" + BAD } }], ["x" + BAD]: 1 });
  assert.equal(doc.width, 1920);
  assert.equal("height" in doc, false);
  assert.doesNotMatch(JSON.stringify(doc.clips) .replace(/"(?=[:,}\]{\[]|\w+":)|(?<=[{,:\[])"/g, ""), /[<>`]/);
  assert.deepEqual(Object.keys(doc).sort(), ["clips", "width"]);
});

test("ids, kinds, colours and option names lose markup; references still match", () => {
  const doc = clean({
    media: [{ id: "m" + BAD, name: "N" + BAD, kind: "video" + BAD }],
    clips: [{ id: "c" + BAD, mediaId: "m" + BAD, kind: "video", track: "V1" + BAD, parent: "c" + BAD, props: { color: "#fff" + BAD, blend: "screen" + BAD, text: "T" + BAD }, keyframes: { ["scale" + BAD]: [], opacity: [] } }],
    tracks: [{ id: "V1" + BAD, kind: "video" }], lockedTracks: ["V1" + BAD],
  });
  const c = doc.clips[0], m = doc.media[0], bad = /[<>"'`]/;
  for (const v of [c.id, c.mediaId, c.track, c.parent, c.props.blend, m.id, m.kind, doc.tracks[0].id, doc.lockedTracks[0]]) assert.doesNotMatch(v, bad);
  assert.equal(c.mediaId, m.id);
  assert.equal(c.track, doc.tracks[0].id);
  assert.equal(c.parent, c.id);
  assert.equal(c.props.color, undefined, "a colour that isn't one falls back to the default");
  assert.deepEqual(Object.keys(c.keyframes), ["opacity"]);
  assert.equal(m.name, "N" + BAD, "written text is kept (it is escaped where it is shown)");
  assert.equal(c.props.text, "T" + BAD);
});

test("the editor cleans every project it applies, before anything else reads it", () => {
  const src = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const at = src.indexOf("function applyProject(data, opts = {}) {");
  assert.ok(at > 0);
  assert.match(src.slice(at, at + 260), /FableCutGuard\.clean\(data\)/);
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.indexOf('src="doc-guard.js"') > 0 && html.indexOf('src="doc-guard.js"') < html.indexOf('src="app.js"'));
});

test("the Inspector escapes what it puts in colour fields, options and headings", () => {
  const src = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.deepEqual(src.match(/type="color"[^>]*value="\$\{(?!escapeHtml|\/)[^}]*p\.[^}]*\}/g) || [], []);
  assert.ok(!src.includes("<h3>Clip — ${c.kind}"));
  assert.ok(src.includes('<textarea data-k="text">${escapeHtml(p.text)}</textarea>'), "a title's text can't close its own field");
});

test("every other list the editor loads goes through it too", () => {
  const src = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  for (const s of ["FableCutGuard.clean(await r.json())", "FableCutGuard.clean(data.projects", "FableCutGuard.clean(data.templates", "FableCutGuard.clean(data.versions"]) assert.ok(src.includes(s), s);
});
