/* Looks (color.js LOOKS / lookGrade) and the setGrade op that applies them, plus the new built-in
   style lists: each one must be valid, scale from neutral, and reach agents by name. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const { ROOT } = require("./helpers");
const Color = require(path.join(ROOT, "color.js"));
const Ops = require(path.join(ROOT, "project-ops.js"));
const Captions = require(path.join(ROOT, "captions.js"));
const Templates = require(path.join(ROOT, "templates.js"));
const DOCS = fs.readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8");

test("every look is a valid grade, full at 1, neutral at 0, half-way at 0.5", () => {
  const ids = Object.keys(Color.LOOKS);
  assert.ok(ids.length >= 24, "24 looks ship");
  for (const id of ids) {
    const full = Color.lookGrade(id, 1);
    assert.ok(full, id + " changes something");
    assert.equal(Color.lookGrade(id, 0), null, id + " at strength 0 is neutral");
    const half = Color.lookGrade(id, 0.5);
    if ("saturation" in full) assert.ok(Math.abs(half.saturation - (100 + (full.saturation - 100) / 2)) < 1e-9, id + " saturation halves");
    assert.ok(DOCS.includes(id), id + " is documented in CLAUDE.md");
  }
  assert.throws(() => Color.lookGrade("nope"), /look must be one of/);
});

test("looks change real colours and keep them in range", () => {
  const swatches = [[0.03, 0.03, 0.03], [0.8, 0.6, 0.5], [0.5, 0.5, 0.5], [0.4, 0.62, 0.9], [0.95, 0.95, 0.95]];
  for (const id of Object.keys(Color.LOOKS)) {
    const P = Color.prepareGrade(Color.lookGrade(id, 1));
    const outs = swatches.map((s) => Color.gradePixel(s, P));
    for (const o of outs) for (const v of o) assert.ok(v >= 0 && v <= 1 && Number.isFinite(v), id + " stays in 0…1");
    assert.ok(outs.some((o, i) => o.some((v, j) => Math.abs(v - swatches[i][j]) > 0.02)), id + " visibly changes the picture");
  }
});

test("setGrade applies a look: it replaces the primary grade, keeps the layers, merges a grade on top", () => {
  const proj = { revision: 1, width: 1920, height: 1080, fps: 30, media: [{ id: "m", name: "a.mp4", kind: "video", src: "/media/a.mp4", duration: 10 }],
    clips: [{ id: "c", kind: "video", mediaId: "m", track: "V1", start: 0, in: 0, duration: 5,
      props: { grade: { exposure: 0.5, layers: [{ name: "Skin", qualifier: { hue: [25, 40, 20] }, saturation: 90 }] } } }] };
  Ops.applyPatch(proj, [{ op: "setGrade", id: "c", look: "sepia", grade: { exposure: 0.2 } }]);
  const g = proj.clips[0].props.grade;
  assert.equal(g.saturation, 0, "the look's grade");
  assert.equal(g.exposure, 0.2, "the grade on top (the old exposure is gone)");
  assert.equal(g.layers[0].name, "Skin", "layers stay");
  Ops.applyPatch(proj, [{ op: "setGrade", id: "c", look: "warm-film", replace: true }]);
  assert.equal(proj.clips[0].props.grade.layers[0].name, "Skin", "layers stay with replace:true too");
  assert.throws(() => Ops.applyPatch(proj, [{ op: "setGrade", id: "c", look: "nope" }]), /look must be one of/);
  for (const strength of [-0.1, 1.5, "0.5", NaN]) assert.throws(() => Ops.applyPatch(proj, [{ op: "setGrade", id: "c", look: "sepia", strength }]), /strength must be a number from 0 to 1/);
  assert.throws(() => Ops.applyPatch(proj, [{ op: "setGrade", id: "c" }]), /needs grade/);
});

test("the new caption styles, presets and title styles are documented and reach agents", () => {
  for (const k of Object.keys(Captions.STYLES)) assert.ok(DOCS.includes("`" + k + "`"), "caption style " + k + " in CLAUDE.md");
  for (const p of Templates.PRESETS) assert.ok(DOCS.includes("`" + p.id + "`"), "preset " + p.id + " in CLAUDE.md");
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const styles = [...app.slice(app.indexOf("const TITLE_STYLES = {"), app.indexOf("const STYLE_CYCLE")).matchAll(/^  (\w+): \{ label:/gm)].map((m) => m[1]);
  assert.ok(styles.length >= 36, "36 title styles");
  for (const k of styles.filter((k) => k !== "plain")) assert.ok(DOCS.includes("`" + k + "`"), "title style " + k + " in CLAUDE.md");
  const filters = [...app.slice(app.indexOf("const FILTER_PRESETS = {"), app.indexOf("const SYSTEM_FONTS")).matchAll(/^  "?([\w-]+)"?: \{/gm)].map((m) => m[1]);
  assert.ok(filters.length >= 40, "40 filters");
  for (const k of filters.filter((k) => k !== "none")) assert.ok(DOCS.includes(k), "filter " + k + " in CLAUDE.md");
});

test("a filter's hue and colour shift survive its own filters", () => {
  // buildFilter writes hue-rotate before grayscale, so full grayscale wipes the hue; the temperature / tint
  // shift runs before every CSS filter, so it is wiped too. A toned black-and-white has to desaturate instead.
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const block = app.slice(app.indexOf("const FILTER_PRESETS = {"), app.indexOf("const SYSTEM_FONTS"));
  // eslint-disable-next-line no-new-func
  const presets = new Function(block.replace("const FILTER_PRESETS =", "return") )();
  for (const [k, p] of Object.entries(presets))
    if ((p.grayscale || 0) >= 100) assert.ok(!p.hue && !p.temperature && !p.tint, `${k}: a hue or colour shift under full grayscale does nothing`);
});

test("every caption style says its weight, so reopening a project draws it the same", () => {
  // a new caption takes the style's props; a project read back fills a missing weight's bold in as true (700)
  for (const [k, S] of Object.entries(Captions.STYLES))
    assert.ok(Number.isFinite(S.props.weight) && S.props.weight > 0, `caption style ${k} sets weight`);
});
