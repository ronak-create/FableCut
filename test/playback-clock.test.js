/* The preview's playhead clock (loop() in app.js). The music plays on its own clock, and syncMedia seeks it back
   to the playhead when they drift 0.25 s apart. A playhead that lost time on slow frames (it was capped at 0.1 s
   per frame) made that happen about once a second on heavy footage: the preview crackled while the export was
   clean. Sliced out of the browser script by name, like markers-transport.test.js does. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const { ROOT } = require("./helpers");

const SRC = fs.readFileSync(path.join(ROOT, "app.js"), "utf8").replace(/\r\n/g, "\n");
function slice(startMarker, endMarker) {
  const a = SRC.indexOf(startMarker);
  const b = SRC.indexOf(endMarker, a);
  assert.ok(a >= 0, `start marker not found: ${startMarker}`);
  assert.ok(b > a, `end marker not found after it: ${endMarker}`);
  return SRC.slice(a, b);
}
// the part of loop() that moves the playheads, up to where it draws
const CLOCK = slice("function loop(ts) {", "  const draw = frameDue(ts);") + "  return dt;\n}";

function player({ playing = true, source = false, rate = 1, dur = 600 } = {}) {
  const state = { playing: playing && !source, time: 0, pps: 100, exporting: false, rendering: false,
    source: { playing: playing && source, time: 0, in: null } };
  const calls = [];
  const env = {
    state, project: {}, exportWindow: null,
    els: { timelineScroll: { scrollLeft: 0, clientWidth: 1000 } },
    projDur: () => dur, playRate: () => rate, playLimited: () => false, playStopAt: (d) => d,
    sourceStopAt: () => dur, tlCentred: () => true, isSourceMode: () => false,
    syncMedia(from) { calls.push(["syncMedia", from, state.playing]); },
    pause(opts) { calls.push(["pause", opts]); state.playing = false; },
    pauseSource() { state.source.playing = false; }, finishExport() {},
  };
  // eslint-disable-next-line no-new-func
  const loop = new Function("env", `with (env) { let lastTs = null; ${CLOCK}\n return loop; }`)(env);
  return { state, loop, calls };
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: expected ${b}, got ${a}`);

test("a slow frame moves the playhead by all of its time", () => {
  const { state, loop } = player();
  loop(1000);
  loop(1350);   // a 350 ms frame: heavy footage, a busy page
  near(state.time, 0.35, "playhead after one 350 ms frame");
  loop(1350 + 1000 / 60);
  near(state.time, 0.35 + 1 / 60, "then a normal frame");
});

test("over many slow frames the playhead keeps wall-clock time (no drift for syncMedia to seek away)", () => {
  const { state, loop } = player();
  let ts = 0;
  loop(ts);
  for (let i = 0; i < 300; i++) { ts += i % 3 === 2 ? 166 : 16.7; loop(ts); }   // every third frame takes 166 ms
  near(state.time, ts / 1000, "playhead after 300 frames");
});

test("the preview rate and the Source monitor follow the same clock", () => {
  const fast = player({ rate: 2 });
  fast.loop(0); fast.loop(500);
  near(fast.state.time, 1, "2x preview: 500 ms of wall time is 1 s of timeline");
  const src = player({ source: true });
  src.loop(0); src.loop(400);
  near(src.state.source.time, 0.4, "Source monitor after a 400 ms frame");
});

test("reverse Source playback stops exactly at In, even though pausing adopts the player's time", () => {
  const { state, loop } = player({ source: true, rate: -1 });
  state.source.time = 2; state.source.in = 1.5;
  const env = { pauseSource() { state.source.playing = false; state.source.time = 0.9; } };   // the player's own position
  // swap in a pauseSource that overwrites the time, like the real one does with the element's currentTime
  // eslint-disable-next-line no-new-func
  const loop2 = new Function("env", "inner", `with (env) { let lastTs = null; ${CLOCK}\n return loop; }`)(
    Object.assign(Object.create(null), { state, project: {}, exportWindow: null, els: { timelineScroll: { scrollLeft: 0, clientWidth: 1000 } },
      projDur: () => 600, playRate: () => -1, playLimited: () => false, playStopAt: (d) => d, sourceStopAt: () => 600,
      tlCentred: () => true, pause() {}, finishExport() {} }, env));
  void loop;
  loop2(0); loop2(1000);   // a 1 s frame crosses In
  near(state.source.time, 1.5, "stopped at In");
  assert.equal(state.source.playing, false, "paused");
});

test("paused, the playhead doesn't move; meters still get a capped step", () => {
  const { state, loop } = player({ playing: false });
  loop(0);
  const dt = loop(5000);
  near(state.time, 0, "paused playhead");
  near(dt, 0.1, "meter step stays capped at 0.1 s");
});

/* syncMedia: a short audio clip that one long frame jumps right over still plays (late), and a seek doesn't. */
const SYNC = slice("const lateVoices = new Map();", "function seekMediaWhilePaused(");
function mixer(clip, props = null) {
  const el = { paused: true, currentTime: 99, playbackRate: 1, volume: 1, plays: 0,
    play() { this.paused = false; this.plays++; return Promise.resolve(); }, pause() { this.paused = true; } };
  const state = { playing: true, time: 0 };
  const clock = { now: 1000, renders: true, rate: 1, evals: [], timers: [] };
  // timers run when the test says so: clock.run() fires the ones due by clock.now
  clock.run = () => { for (const tm of clock.timers) if (!tm.done && tm.at <= clock.now) { tm.done = true; tm.fn(); } };
  const env = {
    performance: { now: () => clock.now }, clipEnd: (c) => c.start + c.duration,
    setTimeout: (fn, ms) => clock.timers.push({ fn, at: clock.now + ms, done: false }),
    clearTimeout: (h) => { if (h) clock.timers[h - 1].done = true; },
    state, runtime: { audio: null, clipGain: new Map(), clipEls: new Map([[clip.id, el]]) }, VIDEO_PREFETCH_SEC: 0.85,
    playRate: () => clock.rate, animateMixFx() {}, mediaClips: () => [clip], getClipEl: () => el, clipRenders: () => clock.renders,
    mediaTimeAt: (c, t) => c.in + (t - c.start), activeAt: (c, t) => t >= c.start && t < c.start + c.duration,
    evalProps: (c, t) => { clock.evals.push(t); return props ? props(t) : { speed: 1, volume: 1 }; }, clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
    driveClipChain() {}, muteClipChain() {}, clipAudioGain: () => 1,
  };
  // eslint-disable-next-line no-new-func
  const api = new Function("env", `with (env) { ${SYNC}\n return { syncMedia, keepLateVoices, stopLateVoices }; }`)(env);
  return { state, el, clock, ...api };
}

test("a sound shorter than one slow frame still plays, from its In, instead of being skipped", () => {
  const { state, el, clock, syncMedia } = mixer({ id: "c_click", kind: "audio", start: 1.1, in: 2, duration: 0.15 });
  state.time = 1.35;   // one 350 ms frame went from 1.0 s right over the clip (1.1–1.25 s)
  syncMedia(1.0);
  assert.equal(el.paused, false, "the clip plays");
  near(el.currentTime, 2, "from its In");
  clock.now += 20; state.time = 1.37;
  syncMedia(1.35);
  assert.equal(el.paused, false, "and keeps playing its late turn on the next frame");
  assert.equal(el.plays, 1, "started once");
  clock.now += 200; state.time = 1.57;   // its 150 ms are over
  syncMedia(1.37);
  assert.equal(el.paused, true, "then stops");
});

test("a late turn ends when its clip is switched off", () => {
  const { state, el, clock, syncMedia } = mixer({ id: "c_click", kind: "audio", start: 1.1, in: 0, duration: 0.15 });
  state.time = 1.35; syncMedia(1.0);
  assert.equal(el.paused, false, "playing late");
  clock.now += 20; clock.renders = false; state.time = 1.37;
  syncMedia(1.35);
  assert.equal(el.paused, true, "a disabled clip goes quiet at once");
});

test("a seek past a short sound doesn't play it, and neither does a frame that never reached it", () => {
  const seek = mixer({ id: "c_click", kind: "audio", start: 1.1, in: 0, duration: 0.15 });
  seek.state.time = 5;
  seek.syncMedia();   // a jump made by setTime: no step from the loop
  assert.equal(seek.el.paused, true, "seeking over it stays silent");
  const before = mixer({ id: "c_click", kind: "audio", start: 1.1, in: 0, duration: 0.15 });
  before.state.time = 1.05;
  before.syncMedia(1.0);
  assert.equal(before.el.paused, true, "not reached yet");
});

test("playback still stops at the end", () => {
  const { state, loop } = player({ dur: 1 });
  loop(0); loop(2500);
  near(state.time, 1, "clamped to the end");
  assert.equal(state.playing, false, "paused at the end");
});

test("a late sound's fades follow the rate it plays at, even when the preview rate changes", () => {
  const { state, el, clock, syncMedia } = mixer({ id: "c_click", kind: "audio", start: 1.1, in: 0, duration: 1 });
  state.time = 2.2; syncMedia(1.0);   // started late at 1x
  clock.rate = 2; clock.now += 500; state.time = 2.7;   // the user picks 2x half a second later
  syncMedia(2.2);
  assert.equal(el.paused, false, "still playing");
  near(clock.evals.at(-1), 1.6, "half a second in at 1x, not a full second at 2x");
});

test("a sound the last frame jumps over plays out after playback stops at the end, then stops on time", () => {
  const { state, el, clock, syncMedia, keepLateVoices } = mixer({ id: "c_ding", kind: "audio", start: 1.1, in: 0, duration: 0.15 });
  state.time = 1.35;   // the end of the timeline
  syncMedia(1.0);      // the loop starts what the final frame jumped over…
  state.playing = false; keepLateVoices();   // …then pause({keepLate:true})
  assert.equal(el.paused, false, "the sound plays");
  clock.now += 50; syncMedia(null);
  assert.equal(el.paused, false, "and keeps playing while playback is stopped");
  clock.now += 110; clock.run();
  assert.equal(el.paused, true, "its timer ends it at its own end");
});

test("pressing pause or seeking stops a late sound at once", () => {
  const { state, el, syncMedia, keepLateVoices, stopLateVoices } = mixer({ id: "c_ding", kind: "audio", start: 1.1, in: 0, duration: 0.15 });
  state.time = 1.35; syncMedia(1.0);
  state.playing = false; keepLateVoices();
  stopLateVoices();   // pause(), setTime() and play() call this
  assert.equal(el.paused, true, "stopped");
  syncMedia(null);
  assert.equal(el.paused, true, "and stays stopped");
});

test("reaching the end, the loop starts the last frame's sounds before it pauses, keeping them", () => {
  const { loop, calls } = player({ dur: 1 });
  loop(0); loop(1500);
  assert.deepEqual(calls[0], ["syncMedia", 0, true], "syncMedia from where the frame began, while still playing");
  assert.deepEqual(calls[1], ["pause", { keepLate: true }], "then pause, keeping the sounds playing late");
});

test("the loop stays awake while a sound finishes after the end, so its fades keep moving", () => {
  const BUSY = slice("function loopBusy(now) {", "/* The audio graph");
  const env = { state: { source: {} }, lateVoices: new Map(), lastActivity: 0, ACTIVE_MS: 1500 };
  // eslint-disable-next-line no-new-func
  const loopBusy = new Function("env", `with (env) { ${BUSY}\n return loopBusy; }`)(env);
  assert.equal(loopBusy(10000), false, "idle: nothing playing, no recent input");
  env.lateVoices.set("c_ding", { tail: true });
  assert.equal(loopBusy(10000), true, "a late sound still playing keeps it awake");
  env.lateVoices.clear();
  assert.equal(loopBusy(10000), false, "and it sleeps again once the sound is done");
});

test("switching to Source, or playing it, stops a timeline sound still finishing after the end", async () => {
  const calls = [];
  const env = {
    state: { monitorMode: "program", playing: false, audioHold: false, source: { mediaId: "m_a", time: 0, in: null, out: null } },
    pause() { calls.push("pause"); }, stopLateVoices() { calls.push("stopLateVoices"); }, pauseSource() {},
    syncMonitorModeUI() {}, scheduleAudioHoldRefresh() {}, toast() {}, setAudioHold() {}, sourceDur: () => 10,
    playRate: () => 1, setSourceTime() {}, sourceMedia: () => ({ kind: "audio" }), ensureSourceEl: () => null,
    ensureAudio: () => ({ ctx: { resume() {} } }), syncPlayButton() {}, noteActivity() {}, syncSourceMedia() {},
    performance: { now: () => 0 }, lastTs: null,
  };
  const SRC_FNS = slice("function setMonitorMode(mode) {", "function releaseSourceEl()") +
    slice("async function playSource() {", "function toggleTransportPlay()");
  // eslint-disable-next-line no-new-func
  const api = new Function("env", `with (env) { ${SRC_FNS}\n return { setMonitorMode, playSource }; }`)(env);
  api.setMonitorMode("source");
  assert.deepEqual(calls, ["stopLateVoices"], "timeline stopped already: its late sound still stops");
  calls.length = 0;
  await api.playSource();
  assert.deepEqual(calls, ["stopLateVoices"], "Source play stops it too");
  calls.length = 0; env.state.playing = true;
  await api.playSource();
  assert.deepEqual(calls, ["pause"], "while the timeline plays, pause() does it (it stops late sounds itself)");
});

test("a late sound's entry goes when its clip is released, or Audio Hold pauses playback (the loop can sleep again)", () => {
  const calls = [];
  const env = {
    runtime: { clipEls: new Map([["c_a", { pause() {}, src: "x" }]]), clipGain: new Map(), riveInst: new Map() }, disposeClipChain() {},
    stopLateVoice(id) { calls.push(["stopLateVoice", id]); }, stopLateVoices() { calls.push(["stopLateVoices"]); },
    state: { playing: true, source: { playing: false }, exporting: false, rendering: false, audioHold: false },
    pauseSource() { calls.push(["pauseSource"]); }, syncPlayButton() {}, refreshAudioHold() {}, stopAudioHoldNodes() {},
    els: {},
  };
  const FNS = slice("function releaseClipEl(id) {", "\n}\n") + "\n}\n" + slice("function setAudioHold(on) {", "/* ── Preview playback speed");
  // eslint-disable-next-line no-new-func
  const api = new Function("env", `with (env) { ${FNS}\n return { releaseClipEl, setAudioHold }; }`)(env);
  api.releaseClipEl("c_a");
  assert.deepEqual(calls[0], ["stopLateVoice", "c_a"], "releasing a clip stops its late sound");
  calls.length = 0;
  api.setAudioHold(true);
  assert.deepEqual(calls, [["stopLateVoices"], ["pauseSource"]], "Audio Hold pausing playback stops late sounds too");
});

test("a realtime export starts the media under its first frame at once, as play() does", () => {
  const calls = [];
  const env = {
    state: { playing: false }, pauseSource() {}, setMonitorMode() {}, stopLateVoices() {}, syncPlayButton() {}, noteActivity() {},
    performance: { now: () => 0 }, lastTs: null, syncMedia(from) { calls.push(["syncMedia", from, env.state.playing]); },
  };
  const TAIL = slice("  pauseSource();\n  setMonitorMode(\"program\");\n  state.playing = true;", "\nfunction finishExport(");
  // eslint-disable-next-line no-new-func
  new Function("env", `with (env) { ${TAIL.replace(/\n}\s*$/, "")}\n }`)(env);
  assert.deepEqual(calls, [["syncMedia", undefined, true]], "synced once, while playing, with no step (a clip at the start isn't skipped)");
});

test("a late sound with a speed ramp keeps ramping", () => {
  const { state, el, clock, syncMedia } = mixer({ id: "c_r", kind: "audio", start: 1.1, in: 0, duration: 0.3 },
    (t) => ({ speed: t >= 1.2 ? 2 : 1, volume: 1 }));
  state.time = 1.5; syncMedia(1.0);   // jumped over: starts late at 1x
  assert.equal(el.playbackRate, 1, "starts at its speed there");
  clock.now += 150; state.time = 1.65;   // 0.15 s in: the ramp has reached 2x
  syncMedia(1.5);
  assert.equal(el.playbackRate, 2, "follows the ramp");
});

test("removing a file from the bin releases its clips' players (and a sound still playing late)", () => {
  const released = [];
  const project = { media: [{ id: "m_a" }, { id: "m_b" }], clips: [{ id: "c1", mediaId: "m_a" }, { id: "c2", mediaId: "m_b" }], comps: [] };
  const env = {
    project, state: { compCtx: null, source: {} }, runtime: {}, SeqLib: { others: () => [] }, seqRoot: () => project,
    pushUndo() {}, releaseClipEl(id) { released.push(id); }, pruneRiveMedia() {}, clearSource() {}, renderBin() {}, scheduleSave() {}, renderInspector() {},
    toast() {}, openSequenceName: () => "Main",
  };
  // eslint-disable-next-line no-new-func
  const FN = slice("function removeMediaFromBin(m) {", "\n}\n") + "\n}\n";
  // eslint-disable-next-line no-new-func
  const rm = new Function("env", `with (env) { ${FN} return removeMediaFromBin; }`)(env);
  rm({ id: "m_a" });
  assert.deepEqual(released, ["c1"], "only the removed file's clip");
  assert.deepEqual(project.clips.map((c) => c.id), ["c2"]);
});
