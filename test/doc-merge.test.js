/* doc-merge.js: an unsaved edit and an outside change to the same project, both kept. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { merge, same } = require("../doc-merge.js");
const Seq = require("../sequences.js");

const clip = (id, start, o = {}) => ({ id, kind: "text", track: "V1", start, in: 0, duration: 2, name: id, props: { text: id, x: 0, opacity: 1 }, ...o });
const doc = (o = {}) => ({ name: "P", width: 1920, height: 1080, fps: 30, revision: 4, media: [{ id: "m1", name: "a.mp4" }], folders: [], markers: [], clips: [clip("a", 0), clip("b", 2), clip("c", 4)], ...o });
const copy = (d) => JSON.parse(JSON.stringify(d));
const run = (change, outside, base = doc()) => {
  const m = copy(base), t = copy(base); change(m); outside(t); t.revision = 9;
  const before = JSON.stringify([base, m, t]), out = merge(base, m, t);
  assert.equal(JSON.stringify([base, m, t]), before, "the three documents stay as they were");
  assert.equal(out.doc.revision, 9);
  return { ...out, get: (id) => out.doc.clips.find((c) => c.id === id), ids: out.doc.clips.map((c) => c.id).join() };
};

test("what each side changed is kept, down to one property of the same clip", () => {
  const r = run((m) => { m.clips[0].start = 1.5; m.clips[1].props.text = "mine"; }, (t) => { t.clips[0].name = "agent"; t.clips[1].props.x = 40; t.clips[2].props.opacity = 0.5; t.name = "Renamed"; });
  assert.deepEqual([r.get("a").start, r.get("a").name, r.get("b").props.text, r.get("b").props.x, r.get("c").props.opacity, r.doc.name, r.clashes], [1.5, "agent", "mine", 40, 0.5, "Renamed", 0]);
});

test("only one side changed: exactly that side", () => {
  assert.ok(same(run(() => { }, (t) => { t.clips.splice(1, 1); }).doc.clips, [clip("a", 0), clip("c", 4)]));
  assert.ok(same(run((m) => { m.clips.splice(1, 1); }, () => { }).doc.clips, [clip("a", 0), clip("c", 4)]));
});

test("both changed the same property: the person's edit, and it is counted", () => {
  const r = run((m) => { m.clips[0].props.text = "mine"; }, (t) => { t.clips[0].props.text = "agent"; });
  assert.deepEqual([r.get("a").props.text, r.clashes], ["mine", 1]);
});

test("a clip's place in time is one value", () => {
  const r = run((m) => { m.clips[0].start = 10; }, (t) => { t.clips[0].duration = 0.5; t.clips[0].in = 1; t.clips[0].props.x = 7; });
  const a = r.get("a");
  assert.deepEqual([a.start, a.duration, a.in, a.props.x, r.clashes], [10, 2, 0, 7, 1]);
  assert.deepEqual([run(() => { }, (t) => { t.clips[0].duration = 0.5; t.clips[0].start = 1; }).get("a").duration], [0.5]);
});

test("clips added on both sides are all there, next to the neighbours they had", () => {
  const r = run((m) => { m.clips.splice(1, 0, clip("mine", 1)); }, (t) => { t.clips.push(clip("agent", 6)); t.media.push({ id: "m2", name: "b.mp4" }); });
  assert.equal(r.ids, "a,mine,b,c,agent");
  assert.deepEqual(r.doc.media.map((m) => m.id), ["m1", "m2"]);
});

test("removed on one side and changed on the other follows the person", () => {
  assert.equal(run((m) => { m.clips.splice(0, 1); }, (t) => { t.clips[0].name = "agent"; }).ids, "b,c");
  const r = run((m) => { m.clips[0].name = "mine"; }, (t) => { t.clips.splice(0, 1); });
  assert.equal(r.ids, "a,b,c"); assert.equal(r.get("a").name, "mine");
});

test("an order changed on one side is kept", () => {
  assert.equal(run((m) => { m.clips.reverse(); }, (t) => { t.clips[0].name = "x"; }).ids, "c,b,a");
  assert.equal(run((m) => { m.clips[0].name = "x"; }, (t) => { t.clips.reverse(); }).ids, "c,b,a");
});

test("keyframes: two properties merge, one property both changed is the person's", () => {
  const b = doc(); b.clips[0].keyframes = { x: [{ t: 0, v: 0 }], opacity: [{ t: 0, v: 1 }] };
  const r = run((m) => { m.clips[0].keyframes.x.push({ t: 1, v: 5 }); }, (t) => { t.clips[0].keyframes.opacity.push({ t: 2, v: 0 }); t.clips[0].keyframes.scale = [{ t: 0, v: 2 }]; }, b);
  assert.deepEqual(r.get("a").keyframes, { x: [{ t: 0, v: 0 }, { t: 1, v: 5 }], opacity: [{ t: 0, v: 1 }, { t: 2, v: 0 }], scale: [{ t: 0, v: 2 }] });
});

test("markers, which have no id, and plain lists of names merge entry by entry", () => {
  const b = doc({ markers: [{ t: 1, label: "one" }, { t: 2 }], lockedTracks: ["V1"], media: [{ id: "m1", name: "a.mp4", tags: ["x", "y"] }] });
  const r = run((m) => { m.markers.push({ t: 5, label: "mine" }); m.lockedTracks.push("A1"); m.media[0].tags = ["y"]; }, (t) => { t.markers.splice(1, 1); t.markers.push({ t: 3, label: "agent" }); t.lockedTracks = []; t.media[0].tags.push("z"); }, b);
  assert.deepEqual(r.doc.markers.map((m) => m.label).sort(), ["agent", "mine", "one"]);
  assert.deepEqual([r.doc.lockedTracks, r.doc.media[0].tags, r.clashes], [["A1"], ["y", "z"], 0]);
});

test("both reordered differently: the person's order, counted", () => {
  const r = run((m) => { m.clips = [m.clips[1], m.clips[0], m.clips[2]]; }, (t) => { t.clips = [t.clips[0], t.clips[2], t.clips[1]]; });
  assert.deepEqual([r.ids, r.clashes], ["b,a,c", 1]);
});

test("each side removed a different sequence: one is left, never none", () => {
  const b = doc(); Seq.add(b, { id: "s2", name: "Two" });
  const r = run((m) => { Seq.remove(m, "s2"); }, (t) => { Seq.open(t, "s2"); Seq.remove(t, "main"); }, b);
  assert.deepEqual(Seq.list(Seq.normalize(copy(r.doc))).map((s) => s.id), ["main"], "the one the person kept");
  assert.equal(r.clashes > 0, true);
});

test("both sides adding sequences never makes more than a project can hold", () => {
  const b = doc(); for (let i = 1; i < Seq.MAX - 1; i++) Seq.add(b, { id: "s" + i, name: "S" + i });   // with Main: one short of the limit
  const r = run((m) => { Seq.add(m, { id: "mine", name: "Mine" }); }, (t) => { Seq.add(t, { id: "agent", name: "Agent" }); }, b);
  const ids = Seq.list(Seq.normalize(copy(r.doc))).map((s) => s.id);
  assert.deepEqual([ids.length, ids.includes("mine"), ids.includes("agent"), r.clashes], [Seq.MAX, true, false, 1]);
});

test("a clip edited on one side keeps the file the other side removed", () => {
  const b = doc(); b.clips[0] = { ...b.clips[0], kind: "video", mediaId: "m1" };
  b.comps = [{ id: "cp", name: "C", clips: [{ ...clip("k", 0), kind: "video", mediaId: "m2" }] }]; b.media.push({ id: "m2", name: "b.mp4" });
  const r = run((m) => { m.clips[0].props.x = 9; m.comps[0].clips[0].props.x = 3; }, (t) => { t.media = []; t.clips.splice(0, 1); t.comps[0].clips = []; }, b);
  assert.deepEqual([r.get("a").mediaId, r.doc.media.map((x) => x.id).sort(), r.doc.comps[0].clips.length], ["m1", ["m1", "m2"], 1]);
  assert.deepEqual(run(() => { }, (t) => { t.media = []; }).doc.media, [], "a removal nobody contests stays a removal");
});

test("another sequence added and opened outside: the edit in the first one is kept there", () => {
  const r = run((m) => { m.clips[0].start = 1; }, (t) => { const id = "seq_v"; Seq.add(t, { id, name: "Vertical", width: 1080, height: 1920 }); Seq.open(t, id); t.clips.push(clip("v", 0)); });
  assert.deepEqual([r.doc.sequence, r.doc.width, r.ids], ["seq_v", 1080, "v"]);
  const main = r.doc.sequences.find((s) => s.id === "main");
  assert.deepEqual([main.clips[0].start, main.clips.length, main.width, r.clashes], [1, 3, 1920, 0]);
  assert.equal(Seq.normalize(copy(r.doc)).sequence, "seq_v", "a valid document");
});

test("the user opened another sequence while the first one was changed outside", () => {
  const b = doc(); Seq.add(b, { id: "s2", name: "Two" });
  const r = run((m) => { Seq.open(m, "s2"); m.clips.push(clip("new", 0)); }, (t) => { t.clips[1].name = "agent"; }, b);
  assert.deepEqual([r.doc.sequence, r.ids], ["s2", "new"]);
  assert.equal(r.doc.sequences.find((s) => s.id === "main").clips[1].name, "agent");
});

test("a project with one sequence gets no sequence keys; undefined is no key", () => {
  const r = run((m) => { m.clips[0].start = 1; m.clips[0].locked = undefined; }, (t) => { t.name = "x"; });
  assert.ok(!("sequences" in r.doc) && !("sequence" in r.doc));
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }) && !same({ a: 1 }, { a: 1, b: null }));
});

test("random changes on different clips always merge to both, whoever is called mine", () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const b = doc({ clips: Array.from({ length: 12 }, (_, k) => clip("k" + k, k * 2)) });
    const edit = (d, odd) => { for (let q = 0; q < 4; q++) { const c = d.clips.find((x) => x.id === "k" + (rnd(6) * 2 + odd)); if (!c) continue; const w = rnd(4); if (w === 0) c.start = rnd(50); else if (w === 1) c.props.x = rnd(90); else if (w === 2) c.name = "n" + rnd(99); else d.clips.splice(d.clips.indexOf(c), 1); } if (rnd(2)) d.clips.push(clip("add" + odd, rnd(9))); };
    const m = copy(b), t = copy(b); edit(m, 0); edit(t, 1);
    const x = merge(b, m, t), y = merge(b, t, m), sort = (d) => [...d.clips].sort((p, q) => (p.id < q.id ? -1 : 1));
    assert.equal(x.clashes, 0);
    assert.ok(same(sort(x.doc), sort(y.doc)));
    for (const c of x.doc.clips) { const own = /^add/.test(c.id) ? c.id.slice(3) === "0" : +c.id.slice(1) % 2 === 0; assert.ok(same(c, (own ? m : t).clips.find((q) => q.id === c.id))); }
    assert.equal(x.doc.clips.length, m.clips.length + t.clips.length - b.clips.length);
  }
});

test("the editor loads it after sequences.js and before app.js, and so does the playground", () => {
  const fs = require("node:fs"), path = require("node:path");
  for (const f of ["index.html", "docs/demo/index.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", f), "utf8"), at = (s) => html.indexOf(`src="${s}"`);
    assert.ok(at("sequences.js") > 0 && at("sequences.js") < at("doc-merge.js") && at("doc-merge.js") < at("app.js"), f);
  }
});
