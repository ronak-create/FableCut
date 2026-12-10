/* A cut that ends just short of a clip's end (a silence at the end of a file) must
   still remove that stretch from every lane, not only from the ones punched last. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const ProjectOps = require("../project-ops");

const project = () => ({
  revision: 0, fps: 30, width: 1920, height: 1080,
  media: [{ id: "m1", kind: "video", src: "/media/a.mp4", duration: 10 }],
  clips: [
    { id: "v", kind: "video", track: "V1", mediaId: "m1", start: 0, in: 0, duration: 10, props: {}, linkGroup: "g" },
    { id: "a", kind: "audio", track: "A1", mediaId: "m1", start: 0, in: 0, duration: 10, props: {}, linkGroup: "g" },
  ],
});

for (const op of ["extract", "lift"]) {
  test(`${op} ending within the shortest clip length of the end removes the range on every lane`, () => {
    const doc = project();
    ProjectOps.applyPatch(doc, [{ op, from: 8, to: 9.97 }], {});
    for (const lane of ["V1", "A1"]) {
      const left = doc.clips.filter((c) => c.track === lane).map((c) => [c.start, +c.duration.toFixed(3)]);
      assert.deepEqual(left, [[0, 8]], lane);
    }
  });
}

test("a cut that starts or ends a hair inside a clip leaves no clip shorter than the minimum", () => {
  for (const [from, to] of [[0.0003, 12], [-0, 9.9997]]) {
    const doc = project();
    ProjectOps.applyPatch(doc, [{ op: "lift", from, to }], {});
    assert.deepEqual(doc.clips.map((c) => c.duration), [], `lift ${from}→${to}`);
  }
});

test("a clip parented to one that a cut removes is detached, not left pointing at nothing", () => {
  for (const [from, to] of [[0.0003, 12], [0, 9.9997], [-1, 12]]) {
    const doc = project();
    doc.clips.push({ id: "child", kind: "video", track: "V2", mediaId: "m1", start: 0, in: 0, duration: 10, parent: "v", props: {} });
    ProjectOps.applyPatch(doc, [{ op: "lift", from, to, tracks: ["V1"] }], {});
    assert.equal(doc.clips.some((c) => c.id === "v"), false, `lift ${from}→${to} removes the parent`);
    const child = doc.clips.find((c) => c.id === "child");
    assert.ok(child && !child.parent, `lift ${from}→${to} detaches the child`);
  }
});
