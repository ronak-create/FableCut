/* The marker editor keeps editing the marker after a change from outside replaced the marker objects
   (applyProject), and a failed read of the project keeps an outside change waiting. Sliced out of app.js. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const { ROOT } = require("./helpers");

const SRC = fs.readFileSync(path.join(ROOT, "app.js"), "utf8").replace(/\r\n/g, "\n");
function fn(name) {
  const a = SRC.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return SRC.slice(a, SRC.indexOf("\n}\n", a) + 3);
}

function editor(project, mk) {
  const els = {};
  const el = (k) => (els[k] = els[k] || { value: "", handlers: {}, addEventListener(t, f) { this.handlers[t] = f; }, focus() {}, select() {} });
  const menu = { className: "", set innerHTML(v) {}, querySelector: (sel) => el(sel), querySelectorAll: () => [] };
  const calls = [];
  const env = {
    project, runtime: { projectId: "p1" }, state: { compCtx: null },
    document: { createElement: () => menu }, MARKER_COLORS: { gold: "#fc0" }, fmt: String,
    pushUndo() { calls.push("undo"); }, scheduleSave() { calls.push("save"); }, hideTrackCtxMenu() { calls.push("hide"); },
    showPopover() {},
  };
  // eslint-disable-next-line no-new-func
  new Function("env", `with (env) { ${fn("openMarkerEditor")}\n return openMarkerEditor; }`)(env)(mk, 0, 0);
  return { input: els[".marker-name"], del: els[".marker-del"], calls, env };
}

test("typing a marker's name after an outside change replaced the markers still names the marker in the project", () => {
  const project = { markers: [{ t: 2, label: "dr" }] };
  const { input, calls } = editor(project, project.markers[0]);
  input.value = "dro"; input.handlers.input();
  project.markers = [{ t: 2, label: "dro" }, { t: 5, label: "agent" }];   // applyProject: new objects
  input.value = "drop"; input.handlers.input();
  assert.equal(project.markers[0].label, "drop", "the marker in the project gets the rest of the name");
  assert.equal(project.markers[1].label, "agent", "the agent's marker is untouched");
  assert.equal(calls.filter((c) => c === "undo").length, 2, "typing after the outside change is an undo step of its own");
});

test("uninterrupted typing is one undo step", () => {
  const project = { markers: [{ t: 2 }] };
  const { input, calls } = editor(project, project.markers[0]);
  for (const v of ["d", "dr", "dro", "drop"]) { input.value = v; input.handlers.input(); }
  assert.equal(calls.filter((c) => c === "undo").length, 1);
  assert.equal(project.markers[0].label, "drop");
});

test("two markers at that time now: the editor closes rather than guess which one", () => {
  const project = { markers: [{ t: 2, label: "b" }] };
  const { del, calls } = editor(project, project.markers[0]);
  project.markers = [{ t: 2, label: "a" }, { t: 2, label: "b" }];
  del.handlers.click();
  assert.equal(project.markers.length, 2, "nothing deleted");
  assert.deepEqual(calls, ["hide"]);
});

test("another project or sequence opened: the editor doesn't touch its markers", () => {
  const project = { markers: [{ t: 2 }] };
  const { input, calls, env } = editor(project, project.markers[0]);
  env.runtime.projectId = "p2"; project.markers = [{ t: 2, label: "theirs" }];
  input.value = "x"; input.handlers.input();
  assert.equal(project.markers[0].label, "theirs", "untouched");
  assert.deepEqual(calls, ["hide"]);
});

test("if the marker was removed meanwhile, the editor closes instead of editing a ghost", () => {
  const project = { markers: [{ t: 2 }] };
  const { input, calls } = editor(project, project.markers[0]);
  project.markers = [];
  input.value = "x"; input.handlers.input();
  assert.deepEqual(calls, ["hide"]);
});

test("a failed read keeps the outside change waiting and reads it again shortly", () => {
  const timers = [];
  const env = { runtime: { pendingSync: false, pendingForce: false }, syncRetry: 0, clearTimeout() {},
    setTimeout: (f, ms) => { timers.push(ms); return 1; }, syncFromServer() {} };
  // eslint-disable-next-line no-new-func
  const retrySync = new Function("env", `with (env) { ${fn("retrySync")}\n return retrySync; }`)(env);
  assert.equal(retrySync(true), false);
  assert.equal(env.runtime.pendingSync, true, "still waiting");
  assert.equal(env.runtime.pendingForce, true, "a forced reload stays forced");
  assert.deepEqual(timers, [2000], "read again in 2 s");
  assert.match(SRC, /res = await inTime\(fetch\("\/api\/project"[^\n]*\n\s*if \(!res\.ok\) return retrySync\(force\);/, "syncFromServer retries a failed read");
});
