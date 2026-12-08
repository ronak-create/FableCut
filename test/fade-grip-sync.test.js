/* A change from outside that arrives while a fade handle is held waits for the release (state.gesture).
   Letting go without moving saves nothing, so nothing would run it: the release must. Sliced out of app.js. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const { ROOT } = require("./helpers");

const SRC = fs.readFileSync(path.join(ROOT, "app.js"), "utf8").replace(/\r\n/g, "\n");
const a = SRC.indexOf("function startFadeGripGesture(");
const FN = SRC.slice(a, SRC.indexOf("\n}\n", a) + 3);

function grip() {
  const listeners = {}, calls = [];
  const env = {
    state: { gesture: false, pps: 100 }, runtime: { pendingSync: false }, MIN_TRANS_DUR: 0.05,
    window: { addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: (t) => { delete listeners[t]; } },
    isGroupLocked: () => false, toastLocked() {}, selectClip() {}, volGroup: (c) => [c], clipTransitionDur: (t) => t.duration,
    pushUndo() {}, clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)), showTrimReadout() {}, rebuildClips() {},
    hideTrimReadout() {}, renderInspector() {},
    scheduleSave() { calls.push("save"); }, syncFromServer() { calls.push("sync"); },
  };
  // eslint-disable-next-line no-new-func
  const start = new Function("env", `with (env) { ${FN}\n return startFadeGripGesture; }`)(env);
  const clip = { id: "c_a", duration: 4 };
  start({ preventDefault() {}, clientX: 500 }, clip, "in");
  return { env, listeners, calls, clip };
}

test("letting go of a fade handle without moving it runs a change that waited", () => {
  const { env, listeners, calls } = grip();
  assert.equal(env.state.gesture, true, "held");
  env.runtime.pendingSync = true;   // an agent's change arrived meanwhile
  listeners.pointerup();
  assert.equal(env.state.gesture, false, "released");
  assert.deepEqual(calls, ["sync"], "nothing to save, so the waiting change runs now");
});

test("after a drag, the save runs it once answered (not twice)", () => {
  const { env, listeners, calls, clip } = grip();
  env.runtime.pendingSync = true;
  listeners.pointermove({ clientX: 560 });
  listeners.pointerup();
  assert.deepEqual(calls, ["save"], "saved; the save line runs the waiting change");
  assert.equal(clip.transitionIn.type, "fade", "the fade was set");
});

test("with nothing waiting, a click does nothing", () => {
  const { listeners, calls } = grip();
  listeners.pointerup();
  assert.deepEqual(calls, []);
});
