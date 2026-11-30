/* Text backgrounds: props.bgShape (lines | box) through the agent path. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeDataDir, readProject, startMcp } = require("./helpers");

const project = () => ({
  name: "Text bg", width: 1080, height: 1920, fps: 30, revision: 1, media: [], clips: [],
});

test("agent: bgShape is lines | box, saved as set, bad values refused", async (t) => {
  const dir = makeDataDir(t, project());
  const mcp = startMcp(t, dir);
  await mcp.request("initialize", { protocolVersion: "2025-11-25" });
  const patch = (...ops) => mcp.callTool("fablecut_patch_project", { ops });
  const clip = (id) => readProject(dir).clips.find((c) => c.id === id);

  let r = await patch({ op: "addClip", clip: { id: "c_t", kind: "text", track: "V1", start: 0, duration: 3,
    props: { text: "Overexplains, chases, rescues, controls.", fontSize: 36, boxW: 440, boxH: 300,
      bgOpacity: 0.6, bgShape: "box" } } });
  assert.equal(r.isError, false, r.text);
  assert.equal(clip("c_t").props.bgShape, "box");

  r = await patch({ op: "updateClip", id: "c_t", set: { props: { bgShape: "lines" } } });
  assert.equal(r.isError, false, r.text);
  assert.equal(clip("c_t").props.bgShape, "lines");

  r = await patch({ op: "updateClip", id: "c_t", set: { props: { bgShape: "pill" } } });
  assert.match(r.text, /bgShape is lines \| box/);
  assert.equal(clip("c_t").props.bgShape, "lines", "a refused patch saves nothing");

  r = await patch({ op: "addClip", clip: { id: "c_u", kind: "text", track: "V2", start: 0, duration: 3, props: { bgShape: 1 } } });
  assert.match(r.text, /bgShape is lines \| box/);
  assert.equal(clip("c_u"), undefined);
});
