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

test("every reference follows its id: the open sequence, collections, templates, tables keyed by id", () => {
  const doc = clean({
    sequence: "cut&1", sequences: [{ id: "main", name: "Main", clips: [] }, { id: "cut&1", name: "R&B" }],
    media: [{ id: "m&1", name: "m&1", kind: "video", src: "/media/a&b.mp4" }, { id: "m2", kind: "audio", derivedFrom: "m&1" }],
    collections: [{ id: "c'1", name: "Best", media: ["m&1", "m2"] }],
    clips: [{ id: "a", mediaId: "m&1", props: { matteTrack: "V\"2", anything: "m&1", text: "m&1" } }],
    comps: [{ id: "lt", template: { fields: [{ key: "logo", type: "media", default: "m&1", targets: ["lo'go&:mediaId"] }, { key: "t", type: "text", default: "m&1" }] }, clips: [{ id: "lo'go&", kind: "svg" }] }],
    tracks: [{ id: "V\"2", kind: "video" }], table: { "m&1": { gain: 1 } },
  });
  const m = doc.media[0].id, f = doc.comps[0].template.fields;
  assert.doesNotMatch(m, /[&<>"'`\\]/);
  assert.equal(doc.sequence, doc.sequences[1].id);
  assert.deepEqual(doc.collections[0].media, [m, "m2"]);
  assert.equal(doc.media[1].derivedFrom, m);
  assert.equal(doc.clips[0].mediaId, m);
  assert.equal(doc.clips[0].props.anything, m);
  assert.equal(doc.clips[0].props.matteTrack, doc.tracks[0].id);
  assert.equal(f[0].targets[0], doc.comps[0].clips[0].id + ":mediaId");
  assert.equal(f[0].default, m);
  assert.deepEqual(doc.table, { [m]: { gain: 1 } });
  assert.deepEqual([doc.media[0].name, doc.media[0].src, doc.clips[0].props.text, f[1].default, doc.sequences[1].name], ["m&1", "/media/a&b.mp4", "m&1", "m&1", "R&B"]);
});

test("an id the editor saved before and the same id written again stay two items, each with its references", () => {
  const was = clean({ media: [{ id: "a<" }] }).media[0].id;   // what "a<" became in an earlier save
  for (const media of [[{ id: was }, { id: "a<" }], [{ id: "a<" }, { id: was }]]) {
    const doc = clean({ media: JSON.parse(JSON.stringify(media)), clips: media.map((m, i) => ({ id: "c" + i, mediaId: m.id })), collections: [{ id: "k", media: media.map((m) => m.id) }],
      fields: media.map((m) => ({ targets: [m.id + ":mediaId"] })), table: { [was]: 1, "a<": 2 } }), got = doc.media.map((m) => m.id);
    assert.notEqual(got[0], got[1]);
    assert.ok(got.includes(was), "the one that was fine is left alone");
    got.forEach((id) => { assert.equal(id.length, 2); assert.doesNotMatch(id, /[<>"'`&\\]/); });
    assert.deepEqual(doc.clips.map((c) => c.mediaId), got);
    assert.deepEqual(doc.collections[0].media, got);
    assert.deepEqual(doc.fields.map((f) => f.targets[0]), got.map((id) => id + ":mediaId"));
    assert.deepEqual(doc.table, { [was]: 1, [got.find((id) => id !== was)]: 2 });
    assert.deepEqual(clean(JSON.parse(JSON.stringify(doc))), doc);
  }
  const lost = clean({ media: [{ id: was }], clips: [{ id: "c", mediaId: "a<" }] });
  assert.notEqual(lost.clips[0].mediaId, was, "a reference to nothing doesn't find another item");
});

test("even with every replacement taken, no two items share an id", () => {
  const media = [{ id: "a<" }, { id: "a\ud73c\u28ff" }];
  for (let block = 0x2800; block < 0xd800; block += 0x100) media.push({ id: "a" + String.fromCharCode(block + 0x3c) });
  const doc = clean({ media, clips: [{ id: "c", mediaId: "a<" }] });
  assert.equal(new Set(doc.media.map((m) => m.id)).size, media.length);
  assert.equal(doc.clips[0].mediaId, doc.media[0].id);
  assert.doesNotMatch(doc.media[0].id, /[<>"'`&]/);
});

test("a font that reads like an id stays a font; a key with markup in it goes with its value", () => {
  const doc = clean({ media: [{ id: "L'Avenir", kind: "image" }], clips: [{ id: "c", mediaId: "L'Avenir", props: { font: "L'Avenir", fontCutSet: ["L'Avenir"], "it's": 1, size: 40 } }] });
  assert.equal(doc.clips[0].mediaId, doc.media[0].id);
  assert.notEqual(doc.media[0].id, "L'Avenir");
  assert.deepEqual(doc.clips[0].props, { font: "L'Avenir", fontCutSet: ["L'Avenir"], size: 40 });
});

test("ids that differ still differ, keep their length, and a second cleaning changes nothing", () => {
  const ids = ["cut1", "cut&1", "cut'1", "cut<1", "cut\\1", "cut\n1", "c&ut1"];
  const doc = clean({ sequences: ids.map((id) => ({ id, name: id })) }), got = doc.sequences.map((s) => s.id);
  assert.equal(new Set(got).size, ids.length);
  assert.equal(got[0], "cut1");
  got.forEach((id, i) => { assert.equal(id.length, ids[i].length); assert.doesNotMatch(id, /[&<>"'`\\\u0000-\u001f]/); });
  assert.deepEqual(clean(JSON.parse(JSON.stringify(doc))), doc);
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
