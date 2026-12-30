/* Unit tests for Rive catalogue selection, loop time-mapping, and cleanup
   helpers in app.js. The runtime WASM path is browser-only; these functions
   are pure and sliced out of the source the same way keyframes.test.js works. */
"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const { ROOT } = require("./helpers");

const SRC = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");

function slice(startMarker, endMarker) {
  const a = SRC.indexOf(startMarker);
  const b = SRC.indexOf(endMarker, a);
  assert.ok(a >= 0, `start marker not found: ${startMarker}`);
  assert.ok(b > a, `end marker not found after it: ${endMarker}`);
  return SRC.slice(a, b);
}

const LOGIC = slice("function riveQuantizeTime(", "const RIVE_CDN =");
const {
  riveQuantizeTime, riveLoopLabel, riveMapAnimTime, riveResolveSelection,
  riveSelectionKey, riveOrphanInstIds, riveOrphanMediaIds,
  riveNormalizeBindType, riveBindIsLeaf, riveColorToHex, riveHexToColor,
  riveColorFromValue, riveGuessBindType, riveBindFieldsForArtboard,
  riveResolvedBindData, riveSetBindData, riveClearBindKey, riveBindLabel,
  riveAnimDurationSeconds, riveCanvasSize,
} = new Function(`${LOGIC}\nreturn {
  riveQuantizeTime, riveLoopLabel, riveMapAnimTime, riveResolveSelection,
  riveSelectionKey, riveOrphanInstIds, riveOrphanMediaIds,
  riveNormalizeBindType, riveBindIsLeaf, riveColorToHex, riveHexToColor,
  riveColorFromValue, riveGuessBindType, riveBindFieldsForArtboard,
  riveResolvedBindData, riveSetBindData, riveClearBindKey, riveBindLabel,
  riveAnimDurationSeconds, riveCanvasSize,
};`)();

const CAT = {
  defaultArtboard: "Main",
  artboards: [
    {
      name: "Main", width: 800, height: 450,
      animations: [
        { name: "Intro", duration: 1.2, fps: 60, loop: 0 },
        { name: "Idle", duration: 2, fps: 60, loop: 1 },
      ],
      stateMachines: ["Hover"],
      bindings: {
        viewModel: "News",
        properties: [
          { path: "text", name: "text", type: "string", value: "BREAKING" },
          { path: "live", name: "live", type: "boolean", value: true },
          { path: "accent", name: "accent", type: "color", value: "#ff3366" },
          { path: "Header/title", name: "title", type: "string", value: "City" },
        ],
      },
    },
    {
      name: "Alt", width: 400, height: 400,
      animations: [
        { name: "Spin", duration: 0.8, fps: 30, loop: 2 },
      ],
      stateMachines: [],
    },
    {
      name: "Empty", width: 100, height: 100,
      animations: [],
      stateMachines: ["OnlySM"],
    },
  ],
};

function seekSource(c, timelineT, fps) {
  const speed = c.props?.speed || 1;
  const local = Math.min(Math.max(0, timelineT - c.start), c.duration);
  return riveQuantizeTime(c.in + local * speed, fps);
}

test("empty selection resolves to the default artboard and first animation", () => {
  const sel = riveResolveSelection(CAT, "", "");
  assert.equal(sel.fallback, false);
  assert.equal(sel.artboard.name, "Main");
  assert.equal(sel.animation.name, "Intro");
});

test("named artboard and animation resolve by name, never by index", () => {
  const sel = riveResolveSelection(CAT, "Alt", "Spin");
  assert.equal(sel.fallback, false);
  assert.equal(sel.artboard.name, "Alt");
  assert.equal(sel.animation.name, "Spin");
  assert.equal(sel.animation.loop, 2);
});

test("missing names fall back to the default artboard / first animation", () => {
  const sel = riveResolveSelection(CAT, "GoneBoard", "GoneAnim");
  assert.equal(sel.fallback, true);
  assert.equal(sel.artboard.name, "Main");
  assert.equal(sel.animation.name, "Intro");
});

test("artboard change with a stale animation name falls back on that board", () => {
  const sel = riveResolveSelection(CAT, "Alt", "Intro");
  assert.equal(sel.fallback, true);
  assert.equal(sel.artboard.name, "Alt");
  assert.equal(sel.animation.name, "Spin");
});

test("artboard with no linear animation reports no scrubbable item", () => {
  const sel = riveResolveSelection(CAT, "Empty", "");
  assert.equal(sel.fallback, false);
  assert.equal(sel.artboard.name, "Empty");
  assert.equal(sel.animation, null);
});

test("missing catalogue is not a fallback", () => {
  const sel = riveResolveSelection(null, "Main", "Intro");
  assert.equal(sel.fallback, false);
  assert.equal(sel.artboard, null);
  assert.equal(sel.animation, null);
});

test("selection key changes when media, artboard, or animation changes", () => {
  const a = riveSelectionKey("m1", "Main", "Intro");
  assert.equal(a, riveSelectionKey("m1", "Main", "Intro"));
  assert.notEqual(a, riveSelectionKey("m2", "Main", "Intro"));
  assert.notEqual(a, riveSelectionKey("m1", "Alt", "Intro"));
  assert.notEqual(a, riveSelectionKey("m1", "Main", "Idle"));
});

test("quantize snaps to project fps like animated SVG", () => {
  assert.equal(riveQuantizeTime(0.2, 30), 0.2);
  assert.equal(riveQuantizeTime(1.1, 30), Math.round(1.1 * 30) / 30);
  assert.equal(riveQuantizeTime(0.8, 24), Math.round(0.8 * 24) / 24);
  assert.equal(riveQuantizeTime(0.016, 0), Math.round(0.016 * 30) / 30);
});

test("one-shot clamps and holds the last frame", () => {
  assert.equal(riveLoopLabel(0), "one-shot");
  assert.equal(riveMapAnimTime(-0.2, 1.2, 0), 0);
  assert.equal(riveMapAnimTime(0.5, 1.2, 0), 0.5);
  assert.equal(riveMapAnimTime(1.2, 1.2, 0), 1.2);
  assert.equal(riveMapAnimTime(3, 1.2, 0), 1.2);
});

test("loop wraps; ping-pong reflects", () => {
  assert.equal(riveLoopLabel(1), "loop");
  assert.ok(Math.abs(riveMapAnimTime(2.5, 2, 1) - 0.5) < 1e-12);
  assert.ok(Math.abs(riveMapAnimTime(-0.25, 2, 1) - 1.75) < 1e-12);
  assert.equal(riveLoopLabel(2), "ping-pong");
  assert.ok(Math.abs(riveMapAnimTime(0.3, 0.8, 2) - 0.3) < 1e-12);
  assert.ok(Math.abs(riveMapAnimTime(1.0, 0.8, 2) - 0.6) < 1e-12);
  assert.ok(Math.abs(riveMapAnimTime(1.6, 0.8, 2)) < 1e-12);
});

test("non-sequential source times map independently (0.8 → 0.2 → 1.1)", () => {
  const d = 1.2;
  const times = [0.8, 0.2, 1.1].map((t) => riveMapAnimTime(riveQuantizeTime(t, 30), d, 0));
  assert.deepEqual(times, [
    riveMapAnimTime(riveQuantizeTime(0.8, 30), d, 0),
    riveMapAnimTime(riveQuantizeTime(0.2, 30), d, 0),
    riveMapAnimTime(riveQuantizeTime(1.1, 30), d, 0),
  ]);
  assert.ok(times[0] > times[1]);
  assert.ok(times[2] > times[0]);
});

test("trim and static speed map through in + local×speed, then quantize", () => {
  const c = { start: 4, in: 0.3, duration: 2, props: { speed: 2 } };
  assert.equal(seekSource(c, 4, 30), riveQuantizeTime(0.3, 30));
  assert.equal(seekSource(c, 5, 30), riveQuantizeTime(0.3 + 2, 30));
  assert.equal(seekSource(c, 10, 30), riveQuantizeTime(0.3 + 4, 30));
  const mapped = riveMapAnimTime(seekSource(c, 5, 30), 2, 1);
  assert.ok(Math.abs(mapped - 0.3) < 1e-12);
});

test("speed-ramp source time is the integral of speed, then loop-mapped", () => {
  // two holds: 3× for 1.1s, then 0.4× — same shape as the CLAUDE.md recipe.
  const segs = [{ t: 0, v: 3 }, { t: 1.1, v: 3 }, { t: 1.3, v: 0.4 }];
  const integral = (local) => {
    let acc = 0, prevT = 0, prevV = segs[0].v;
    for (const kf of segs) {
      const t = Math.min(local, kf.t);
      acc += ((prevV + kf.v) / 2) * (t - prevT);
      prevT = kf.t; prevV = kf.v;
      if (kf.t >= local) break;
    }
    if (local > prevT) acc += prevV * (local - prevT);
    return acc;
  };
  const clipIn = 0.2;
  const source = riveQuantizeTime(clipIn + integral(1.3), 30);
  const u = riveMapAnimTime(source, 4, 1);
  assert.ok(source > clipIn + 3);
  assert.ok(u >= 0 && u < 4);
});

test("cleanup drops instances and File handles that left the project", () => {
  assert.deepEqual(riveOrphanInstIds(["c1", "c2"], ["c1", "c2", "c_gone"]), ["c_gone"]);
  assert.deepEqual(riveOrphanInstIds(["c1"], ["c1"]), []);
  assert.deepEqual(riveOrphanMediaIds(["m_keep"], ["m_keep", "m_old"]), ["m_old"]);
  assert.deepEqual(riveOrphanMediaIds(["m_a", "m_b"], ["m_b"]), []);
});

test("bind types normalize from strings, aliases, and C++ integers", () => {
  assert.equal(riveNormalizeBindType("string"), "string");
  assert.equal(riveNormalizeBindType("enumType"), "enum");
  assert.equal(riveNormalizeBindType("viewModel"), "viewModel");
  assert.equal(riveNormalizeBindType("ViewModel"), "viewModel");
  assert.equal(riveNormalizeBindType(1), "string");
  assert.equal(riveNormalizeBindType(6), "enum");
  assert.equal(riveNormalizeBindType(8), "viewModel");
  assert.equal(riveBindIsLeaf("string"), true);
  assert.equal(riveBindIsLeaf("enumType"), true);
  assert.equal(riveBindIsLeaf("viewModel"), false);
  assert.equal(riveBindIsLeaf("list"), false);
  assert.equal(riveBindIsLeaf("trigger"), false);
});

test("Rive colors round-trip through #rrggbb and unsigned ARGB", () => {
  assert.equal(riveColorToHex(0xFF3366AA), "#3366aa");
  assert.equal(riveColorToHex(-1), "#ffffff"); // 0xFFFFFFFF as signed
  assert.equal(riveHexToColor("#3366aa") >>> 0, (0xFF3366AA) >>> 0);
  assert.equal(riveHexToColor("#abc") >>> 0, (0xFFAABBCC) >>> 0);
  assert.equal(riveColorFromValue("#ff0000") >>> 0, riveHexToColor("#ff0000"));
  assert.equal(riveColorFromValue(0x80FF0000) >>> 0, 0x80FF0000 >>> 0);
  assert.equal(riveGuessBindType("#ff3366"), "color");
  assert.equal(riveGuessBindType("hello"), "string");
  assert.equal(riveGuessBindType(true), "boolean");
  assert.equal(riveGuessBindType(1.5), "number");
});

test("bind fields come from the resolved artboard's view-model catalog", () => {
  const main = riveBindFieldsForArtboard(CAT, "Main");
  assert.equal(main.length, 4);
  assert.equal(main[0].path, "text");
  const alt = riveBindFieldsForArtboard(CAT, "Alt");
  assert.deepEqual(alt, []);
  assert.deepEqual(riveBindFieldsForArtboard(null, "Main"), []);
});

test("resolved bind data overlays clip values on file defaults", () => {
  const fields = riveBindFieldsForArtboard(CAT, "Main");
  const merged = riveResolvedBindData(fields, { text: "LIVE", extra: 9 });
  assert.equal(merged.text, "LIVE");
  assert.equal(merged.live, true);
  assert.equal(merged.accent, "#ff3366");
  assert.equal(merged["Header/title"], "City");
  assert.equal(merged.extra, 9);
  const set = riveSetBindData({ text: "A" }, "live", false);
  assert.equal(set.text, "A");
  assert.equal(set.live, false);
  assert.equal(riveClearBindKey(set, "text").live, false);
  assert.equal(riveClearBindKey(set, "text").text, undefined);
  assert.equal(riveClearBindKey({ text: "A" }, "text"), undefined);
  assert.equal(riveBindLabel("Header/title"), "title");
  assert.equal(riveBindLabel("text"), "text");
});

test("Source monitor renders Rive media with clip overrides and fallback duration", async () => {
  const durFn = slice("function sourceDur() {", "function persistSourceMarks()");
  const srcRive = slice("function releaseSourceRive() {", "function drawSourceFrame()");
  const drawFn = slice("function drawSourceFrame() {", "/* ═══════════════════════════ PLAYBACK ENGINE");
  const drawCalls = [];
  const destroyed = [];
  let loadCount = 0;
  let scrubbed = 0;
  let woke = 0;
  const fakeCanvas = { width: 800, height: 450 };
  const fakeCtx = {
    setTransform() {}, fillRect() {}, fillText() {}, drawImage() {},
    filter: "", globalAlpha: 1, fillStyle: "", font: "", textAlign: "", textBaseline: "",
  };
  const m = { id: "m_r1", kind: "rive", name: "anim.riv", duration: null, width: 800, height: 450, riveData: { text: "FILE", live: true } };
  const c = { id: "c_r1", kind: "rive", mediaId: "m_r1", props: { riveArtboard: "Alt", riveAnimation: "Spin", riveData: { text: "CLIP" } } };
  const state = { source: { mediaId: "m_r1", fromClipId: null, time: 0.4, in: null, out: null } };
  const runtime = {
    mediaAux: new Map(),
    sourceRive: null, sourceRivePending: null, sourceRiveFailed: null, sourceRiveGen: 0,
  };
  const bound = [];
  const seeked = [];
  const api = new Function(
    "state", "runtime", "els", "ctx2d", "riveRt", "lastDrawKey",
    "sourceMedia", "getClip", "riveResolveSelection", "riveSelectionKey",
    "riveBindFieldsForArtboard", "applyRiveBindData", "seekAndPaintRive",
    "makeRiveInst", "destroyRiveInst", "ensureRive", "loadRiveMedia", "riveCanvasSize",
    "drawSourceContain", "updateSourceScrub", "noteActivity", "projectFps", "fmt", "clamp",
    `${durFn}\n${srcRive}\n${drawFn}\nreturn { sourceDur, sourceRiveSpec, ensureSourceRive, releaseSourceRive, getSourceRiveCanvas, drawSourceFrame };`
  )(
    state, runtime, { preview: { width: 1920, height: 1080 } }, fakeCtx,
    { rive: {}, failed: false }, "k",
    () => m, (id) => (id === c.id ? c : null),
    riveResolveSelection, riveSelectionKey, riveBindFieldsForArtboard,
    (inst, data) => bound.push(data),
    (inst, t) => { seeked.push(t); return inst.canvas; },
    (_file, w, h, ab, an) => ({
      canvas: { width: w, height: h }, artboardName: ab, animationName: an, mediaId: null, selKey: "",
    }),
    (inst) => destroyed.push(inst),
    async () => {},
    async () => { loadCount++; },
    riveCanvasSize,
    (_ctx, src, sw, sh) => { drawCalls.push({ src, sw, sh }); return true; },
    () => { scrubbed++; },
    () => { woke++; },
    () => 30, (t) => String(t), (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
  );

  // Unprobed Rive falls back to 5s like image/svg, or uses m.duration before catalog loads
  assert.equal(api.sourceDur(), 5);
  m.duration = 2.4;
  assert.equal(api.sourceDur(), 2.4);

  // Once probed, Source uses the resolved animation's duration
  runtime.mediaAux.set("m_r1", { riveFile: {}, riveCatalog: CAT });
  assert.equal(api.sourceDur(), 1.2);

  // First draw kicks off building the Source Rive instance for the default artboard/animation
  api.drawSourceFrame();
  assert.equal(drawCalls.length, 0);
  await new Promise((r) => setImmediate(r));
  assert.ok(runtime.sourceRive);
  assert.equal(runtime.sourceRive.artboardName, "Main");
  assert.equal(runtime.sourceRive.animationName, "Intro");
  assert.equal(scrubbed, 1);
  assert.equal(woke, 1);

  // Next draw paints the Rive canvas with file data defaults at state.source.time
  api.drawSourceFrame();
  assert.equal(drawCalls.length, 1);
  assert.equal(drawCalls[0].sw, 800);
  assert.equal(drawCalls[0].sh, 450);
  assert.deepEqual(bound.at(-1), { text: "FILE", live: true });
  assert.equal(seeked.at(-1), 0.4);

  // Switching to a timeline clip of the same media uses its artboard, animation, duration, and merged data
  state.source.fromClipId = c.id;
  assert.equal(api.sourceDur(), 0.8);
  const spec = api.sourceRiveSpec(m);
  assert.equal(spec.artboard, "Alt");
  assert.equal(spec.animation, "Spin");
  assert.deepEqual(spec.data, { text: "CLIP", live: true });
  api.drawSourceFrame();
  await new Promise((r) => setImmediate(r));
  assert.equal(runtime.sourceRive.artboardName, "Alt");
  assert.equal(runtime.sourceRive.animationName, "Spin");
  assert.equal(destroyed.length, 1);
  api.drawSourceFrame();
  assert.equal(drawCalls.length, 2);
  assert.equal(drawCalls[1].sw, 400);
  assert.equal(drawCalls[1].sh, 400);
  assert.deepEqual(bound.at(-1), { text: "CLIP", live: true });

  // Failed load does not retry every frame until cleared
  runtime.mediaAux.set("m_r1", { riveFile: null, riveCatalog: null });
  api.releaseSourceRive();
  runtime.sourceRiveFailed = api.sourceRiveSpec(m).selKey;
  assert.equal(api.getSourceRiveCanvas(m, 0), null);
  assert.equal(loadCount, 0);
  assert.ok(fakeCanvas);
});

test("Rive data binding flushes artboard.advance(0) before anim.apply on first frame and data changes", () => {
  const code = slice("function riveWriteBind(", "function paintRiveInst(");
  const { applyRiveBindData, bindRiveViewModel, seekRiveInst } = new Function(
    "riveNormalizeBindType", "riveGuessBindType", "riveColorFromValue",
    "riveResolvedBindData", "riveMapAnimTime", "riveDelete",
    `${code}\nreturn { applyRiveBindData, bindRiveViewModel, seekRiveInst };`
  )(riveNormalizeBindType, riveGuessBindType, riveColorFromValue, riveResolvedBindData, riveMapAnimTime, () => {});

  const ops = [];
  const makeProp = (name) => ({
    _v: "",
    get value() { return this._v; },
    set value(v) { this._v = v; ops.push(`write:${name}=${v}`); },
  });
  const props = { text: makeProp("text") };
  const vmi = { string: (k) => props[k] || null };
  const vm = { defaultInstance: () => vmi };
  const file = { defaultArtboardViewModel: () => vm };
  const inst = {
    artboard: {
      bindViewModelInstance: () => ops.push("bind"),
      advance: (dt) => ops.push(`advance:${dt}`),
    },
    anim: {
      time: 0, duration: 2, loopValue: 0,
      apply: (mix) => ops.push(`apply:${mix}`),
    },
    animDuration: 2, animLoop: 0,
  };
  const fields = [{ path: "text", name: "text", type: "string", value: "DEFAULT" }];

  bindRiveViewModel(inst, file);
  assert.equal(inst.bindDirty, true);
  applyRiveBindData(inst, { text: "LIVE" }, fields);
  seekRiveInst(inst, 0);
  assert.deepEqual(ops, ["bind", "write:text=LIVE", "advance:0", "apply:1", "advance:0"]);
  assert.equal(inst.bindDirty, false);

  // Steady-state next frame with identical data: no extra pre-apply advance(0)
  ops.length = 0;
  applyRiveBindData(inst, { text: "LIVE" }, fields);
  seekRiveInst(inst, 1 / 30);
  assert.deepEqual(ops, ["write:text=LIVE", "apply:1", "advance:0"]);

  // Changing data marks dirty and flushes advance(0) before apply(1) again
  ops.length = 0;
  applyRiveBindData(inst, { text: "UPDATED" }, fields);
  seekRiveInst(inst, 2 / 30);
  assert.deepEqual(ops, ["write:text=UPDATED", "advance:0", "apply:1", "advance:0"]);
});

test("failed or in-flight .riv load is not re-fetched on every redraw, and retries on new src", async () => {
  const code = slice("function riveMediaFailed(", "async function prepareRiveFrame(");
  let fetches = 0;
  let resolveFetch = null;
  let failNext = true;
  const media = { id: "m_bad", kind: "rive", src: "/media/bad.riv", width: 0, height: 0, duration: null };
  const clip = { id: "c_bad", kind: "rive", mediaId: "m_bad", props: {} };
  const runtime = {
    projectGen: 1,
    mediaAux: new Map(), riveInst: new Map(), rivePending: new Map(),
    sourceRive: null, sourceRiveFailed: null,
  };
  const state = { dirtyTimeline: false, selId: null, libSelSrc: null };
  const project = { clips: [clip] };
  const api = new Function(
    "runtime", "state", "project", "riveRt", "lastDrawKey",
    "ensureRive", "fetch", "riveDelete", "riveCatalogFromFile", "riveResolveSelection",
    "riveClipSelKey", "riveSelectionKey", "riveNotifyFallback", "destroyRiveInst",
    "makeRiveInst", "grabRiveThumb", "getMedia", "getClip", "anyClip", "renderInspector", "riveCanvasSize",
    "noteActivity", "riveBindFieldsForArtboard", "applyRiveBindData", "seekAndPaintRive",
    "mediaTimeAt", "projectFps",
    `${code}\nreturn { riveMediaFailed, loadRiveMedia, ensureRiveClip, getRiveCanvas };`
  )(
    runtime, state, project, { rive: { load: async () => ({}) }, failed: false }, "k",
    async () => {},
    () => {
      fetches++;
      return new Promise((res) => {
        resolveFetch = () => res(failNext
          ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
          : { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) });
      });
    },
    () => {},
    () => CAT,
    riveResolveSelection,
    () => "m_bad\0Main\0Intro",
    riveSelectionKey,
    () => {},
    () => {},
    () => ({ canvas: { width: 800, height: 450 }, artboardName: "Main", animationName: "Intro" }),
    async () => {},
    (id) => (id === media.id ? media : null),
    () => null,
    (id) => (id === clip.id ? clip : null),
    () => {},
    riveCanvasSize,
    () => {},
    () => [],
    () => {},
    () => null,
    () => 0,
    () => 30,
  );

  // Concurrent redraws while fetch is in flight share one request
  assert.equal(api.getRiveCanvas(clip, 0), null);
  assert.equal(api.getRiveCanvas(clip, 0), null);
  await new Promise((r) => setImmediate(r));
  assert.equal(fetches, 1);

  resolveFetch();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(api.riveMediaFailed(media), true);

  // Subsequent redraws do not re-fetch the failed src
  assert.equal(api.getRiveCanvas(clip, 0), null);
  assert.equal(api.getRiveCanvas(clip, 1), null);
  await new Promise((r) => setImmediate(r));
  assert.equal(fetches, 1);

  // Relinking to a new src retries cleanly and succeeds
  failNext = false;
  media.src = "/media/good.riv";
  assert.equal(api.riveMediaFailed(media), false);
  assert.equal(api.getRiveCanvas(clip, 0), null);
  await new Promise((r) => setImmediate(r));
  assert.equal(fetches, 2);
  resolveFetch();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(api.riveMediaFailed(media), false);
  assert.ok(runtime.riveInst.has(clip.id));
});

test("stale loadRiveMedia completion after projectGen change releases file and leaves current project untouched", async () => {
  const code = slice("function riveMediaFailed(", "async function prepareRiveFrame(");
  const deleted = [];
  let resolveLoad = null;
  const loadedFile = { id: "stale_file" };
  const media = { id: "m_r", kind: "rive", src: "/media/a.riv", width: 100, height: 100, duration: 1 };
  const runtime = {
    projectGen: 1,
    mediaAux: new Map(), riveInst: new Map(), rivePending: new Map(),
    sourceRive: null, sourceRiveFailed: null,
  };
  const project = { clips: [] };
  const api = new Function(
    "runtime", "state", "project", "riveRt", "lastDrawKey",
    "ensureRive", "fetch", "riveDelete", "riveCatalogFromFile", "riveResolveSelection",
    "riveClipSelKey", "riveSelectionKey", "riveNotifyFallback", "destroyRiveInst",
    "makeRiveInst", "grabRiveThumb", "getMedia", "getClip", "anyClip", "renderInspector",
    "noteActivity", "riveBindFieldsForArtboard", "applyRiveBindData", "seekAndPaintRive",
    "mediaTimeAt", "projectFps",
    `${code}\nreturn { loadRiveMedia };`
  )(
    runtime, { dirtyTimeline: false, selId: null, libSelSrc: null }, project,
    { rive: { load: () => new Promise((r) => { resolveLoad = () => r(loadedFile); }) }, failed: false }, "k",
    async () => {},
    async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) }),
    (f) => deleted.push(f),
    () => CAT, riveResolveSelection, () => "", riveSelectionKey, () => {}, () => {}, () => null,
    async () => {}, (id) => (id === media.id ? media : null), () => null, () => null, () => {}, () => {},
    () => [], () => {}, () => null, () => 0, () => 30,
  );

  const p = api.loadRiveMedia(media);
  await new Promise((r) => setImmediate(r));
  // Simulate opening another project with the same media id & src
  runtime.projectGen = 2;
  const freshAux = { marker: "new_project" };
  runtime.mediaAux.set(media.id, freshAux);
  resolveLoad();
  await p;
  assert.deepEqual(deleted, [loadedFile]);
  assert.equal(runtime.mediaAux.get(media.id), freshAux);
  assert.equal(freshAux.riveFile, undefined);
  assert.equal(media.width, 100);
  assert.equal(media.duration, 1);
});

test("loadRiveMedia loads and generates thumbnail during import before media is pushed to project.media", async () => {
  const code = slice("function riveMediaFailed(", "async function prepareRiveFrame(");
  let thumbs = 0;
  const media = { id: "m_new", kind: "rive", src: "/media/fresh.riv" };
  const runtime = {
    projectGen: 1,
    mediaAux: new Map(), riveInst: new Map(), rivePending: new Map(),
    sourceRive: null, sourceRiveFailed: null,
  };
  const api = new Function(
    "runtime", "state", "project", "riveRt", "lastDrawKey",
    "ensureRive", "fetch", "riveDelete", "riveCatalogFromFile", "riveResolveSelection",
    "riveClipSelKey", "riveSelectionKey", "riveNotifyFallback", "destroyRiveInst",
    "makeRiveInst", "grabRiveThumb", "getMedia", "getClip", "anyClip", "renderInspector", "riveCanvasSize",
    "noteActivity", "riveBindFieldsForArtboard", "applyRiveBindData", "seekAndPaintRive",
    "mediaTimeAt", "projectFps",
    `${code}\nreturn { loadRiveMedia };`
  )(
    runtime, { dirtyTimeline: false, selId: null, libSelSrc: null }, { clips: [] },
    { rive: { load: async () => ({ id: "loaded" }) }, failed: false }, "k",
    async () => {},
    async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) }),
    () => {}, () => CAT, riveResolveSelection, () => "", riveSelectionKey, () => {}, () => {}, () => null,
    async () => { thumbs++; },
    () => undefined, // not in project.media yet (importFiles flow)
    () => null, () => null, () => {}, riveCanvasSize, () => {}, () => [], () => {}, () => null, () => 0, () => 30,
  );

  await api.loadRiveMedia(media);
  assert.equal(media.width, 800);
  assert.equal(media.height, 450);
  assert.equal(media.duration, 1.2);
  assert.ok(runtime.mediaAux.get(media.id)?.riveFile);
  assert.equal(thumbs, 1);
});

test("every glyph() icon in app.js has a matching .gx-* SVG mask in compact.css", () => {
  const m = SRC.match(/const GLYPHS = \{([^}]+)\};/);
  assert.ok(m, "GLYPHS found in app.js");
  const names = [...m[1].matchAll(/(\w+):/g)].map((x) => x[1]);
  const css = fs.readFileSync(path.join(ROOT, "compact.css"), "utf8");
  for (const name of names)
    assert.match(css, new RegExp(`\\.gx-${name}\\b`), `missing .gx-${name} in compact.css`);
});

test("compact layout gives Rive clips the same toolbar as images and SVGs", () => {
  const src = fs.readFileSync(path.join(ROOT, "compact.js"), "utf8");
  const m = src.match(/const BARS = \{[\s\S]*?\};\s*const kindBar = [^\n]+;/);
  assert.ok(m, "BARS and kindBar found in compact.js");
  const kindBar = new Function(`${m[0]}\nreturn kindBar;`)();
  assert.equal(kindBar({ kind: "rive" }), "image");
  assert.equal(kindBar({ kind: "svg" }), "image");
});

test("riveAnimDurationSeconds converts animation definition frames to seconds with 60 FPS fallback", () => {
  assert.equal(riveAnimDurationSeconds({ duration: 90, fps: 30 }), 3);
  assert.equal(riveAnimDurationSeconds({ duration: 120, fps: 0 }), 2);
  assert.equal(riveAnimDurationSeconds({ duration: 60 }), 1);
  assert.equal(riveAnimDurationSeconds({ duration: 0, fps: 30 }), 0);
  assert.equal(riveAnimDurationSeconds({ duration: -10, fps: 30 }), 0);
  assert.equal(riveAnimDurationSeconds(null), 0);
});

test("riveCanvasSize caps dimensions at 2048 using one shared aspect-preserving scale", () => {
  assert.deepEqual(riveCanvasSize(800, 450), { w: 800, h: 450 });
  assert.deepEqual(riveCanvasSize(4096, 1024), { w: 2048, h: 512 });
  assert.deepEqual(riveCanvasSize(1024, 4096), { w: 512, h: 2048 });
  assert.deepEqual(riveCanvasSize(5000, 1), { w: 2048, h: 1 });
  assert.deepEqual(riveCanvasSize(0, 0), { w: 1, h: 1 });
});

test("countLibraryAssets counts nested assets and skips .gitkeep / README / LICENSE", () => {
  const os = require("node:os");
  const { countLibraryAssets } = require("../paths");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fc-rive-lib-"));
  try {
    fs.mkdirSync(path.join(tmp, "pack"), { recursive: true });
    fs.writeFileSync(path.join(tmp, ".gitkeep"), "");
    fs.writeFileSync(path.join(tmp, "README.md"), "");
    fs.writeFileSync(path.join(tmp, "LICENSE"), "");
    fs.writeFileSync(path.join(tmp, "one.riv"), "");
    fs.writeFileSync(path.join(tmp, "readme.riv"), "");
    fs.writeFileSync(path.join(tmp, "readme.svg"), "");
    fs.writeFileSync(path.join(tmp, "license.mp3"), "");
    fs.writeFileSync(path.join(tmp, "pack", "two.riv"), "");
    fs.writeFileSync(path.join(tmp, "pack", "README.md"), "");
    fs.writeFileSync(path.join(tmp, "pack", ".DS_Store"), "");
    assert.equal(countLibraryAssets(tmp), 5);
    assert.equal(countLibraryAssets(path.join(tmp, "missing")), 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("style.css styles timeline .thumbs on Rive clips too", () => {
  const css = fs.readFileSync(path.join(ROOT, "style.css"), "utf8");
  assert.match(css, /\.clip\.c-rive\s+\.thumbs\b/);
});

test("riveReadBindField preserves numeric ARGB color alpha through resolve and apply", () => {
  const code = slice("function riveReadBindField(", "function riveFlattenBindProps(") + "\n" +
    slice("function riveWriteBind(", "function bindRiveViewModel(");
  const { riveReadBindField, applyRiveBindData } = new Function(
    "riveNormalizeBindType", "riveColorToHex", "riveGuessBindType",
    "riveColorFromValue", "riveResolvedBindData",
    `${code}\nreturn { riveReadBindField, applyRiveBindData };`
  )(riveNormalizeBindType, riveColorToHex, riveGuessBindType, riveColorFromValue, riveResolvedBindData);

  const colorProp = { value: 0x803366AA };
  const vmi = { color: () => colorProp };
  const raw = riveReadBindField(vmi, "accent", "color");
  assert.equal(raw, 0x803366AA >>> 0);
  const fields = [{ path: "accent", name: "accent", type: "color", value: raw }];
  assert.equal(riveResolvedBindData(fields, undefined).accent, 0x803366AA >>> 0);
  colorProp.value = 0;
  applyRiveBindData({ vmi }, undefined, fields);
  assert.equal(colorProp.value >>> 0, 0x803366AA >>> 0);
});

test("riveBindFieldsHtml labels library reset as file default and clip reset as inherited media default", () => {
  const code = slice("function riveBindFieldRow(", "function wireRiveBindInspector(");
  const { riveBindFieldsHtml } = new Function(
    "escapeHtml", "riveBindLabel", "riveNormalizeBindType", "riveColorInputValue",
    `${code}\nreturn { riveBindFieldsHtml };`
  )((s) => String(s), riveBindLabel, riveNormalizeBindType, () => "#000000");
  const fields = [{ path: "text", name: "text", type: "string", value: "HI" }];
  assert.match(riveBindFieldsHtml(fields, { text: "X" }, ""), /Ctrl-click restores the file default/);
  assert.match(
    riveBindFieldsHtml(fields, { text: "X" }, "", "Ctrl-click restores the inherited media default"),
    /Ctrl-click restores the inherited media default/,
  );
});

test("wireRiveBindInspector captures snapshot before edit, skips no-op focus, and passes it on reset", () => {
  const code = slice("function wireRiveBindInspector(", "function renderLibraryRiveInspector(");
  const makeEl = (dataset, type = "text", value = "OLD") => {
    const listeners = {};
    return {
      dataset, type, value, checked: false,
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      emit: (ev, arg = {}) => (listeners[ev] || []).forEach((fn) => fn(arg)),
    };
  };
  const input = makeEl({ rivePath: "text", riveType: "string" }, "text", "OLD");
  const lab = makeEl({ riveReset: "text" });
  const undo = [];
  const changes = [];
  const resets = [];
  let mediaVal = "OLD";
  const snapFn = () => JSON.stringify({ media: [{ id: "m1", riveData: { text: mediaVal } }] });

  const wire = new Function(
    "els", "pushUndo", "undoSnapshot",
    `${code}\nreturn wireRiveBindInspector;`
  )(
    { inspector: { querySelectorAll: (sel) => (sel === "[data-rive-path]" ? [input] : [lab]) } },
    (s) => undo.push(s),
    () => '{"default":true}',
  );

  wire(
    (_p, _t, v) => { mediaVal = v; changes.push(v); },
    (p) => { mediaVal = "RESET"; resets.push(p); },
    snapFn,
  );

  // Focusing alone records no undo step
  input.emit("focus");
  assert.equal(undo.length, 0);

  // First input records the pre-edit media snapshot; second input does not push another
  input.value = "A";
  input.emit("input");
  input.value = "AB";
  input.emit("input");
  assert.equal(undo.length, 1);
  assert.equal(JSON.parse(undo[0]).media[0].riveData.text, "OLD");
  assert.deepEqual(changes, ["A", "AB"]);

  // Ctrl-click reset records current media snapshot before resetting
  lab.emit("click", { ctrlKey: true, preventDefault() {} });
  assert.equal(undo.length, 2);
  assert.equal(JSON.parse(undo[1]).media[0].riveData.text, "AB");
  assert.deepEqual(resets, ["text"]);
});

test("pruneRiveInsts keeps flattened composition clip instances", () => {
  const code = slice("function pruneRiveInsts()", "function rebuildClips()");
  const destroyed = [];
  const runtime = { riveInst: new Map([["c_top", { id: "c_top" }], ["c_comp~r1", { id: "c_comp~r1" }], ["c_gone", { id: "c_gone" }]]) };
  const pruneRiveInsts = new Function(
    "runtime", "riveOrphanInstIds", "mediaClips", "destroyRiveInst",
    `${code}\nreturn pruneRiveInsts;`
  )(
    runtime, riveOrphanInstIds,
    () => [{ id: "c_top" }, { id: "c_comp~r1" }],
    (inst) => destroyed.push(inst.id),
  );
  pruneRiveInsts();
  assert.deepEqual(destroyed, ["c_gone"]);
  assert.deepEqual([...runtime.riveInst.keys()], ["c_top", "c_comp~r1"]);
});

test("applyDefaultRiveSelection resolves artboard, animation, and duration together", () => {
  const code = slice("function applyDefaultRiveSelection(", "function riveNotifyFallback(");
  const runtime = { mediaAux: new Map([["m1", { riveCatalog: CAT }]]) };
  const applyDefaultRiveSelection = new Function(
    "runtime", "riveResolveSelection",
    `${code}\nreturn applyDefaultRiveSelection;`
  )(runtime, riveResolveSelection);

  const c1 = { duration: 5, props: {} };
  applyDefaultRiveSelection(c1, { id: "m1" }, "Alt");
  assert.equal(c1.props.riveArtboard, "Alt");
  assert.equal(c1.props.riveAnimation, "Spin");
  assert.equal(c1.duration, 0.8);

  const c2 = { duration: 5, props: {} };
  applyDefaultRiveSelection(c2, { id: "m1" }, "Missing");
  assert.equal(c2.props.riveArtboard, "Main");
  assert.equal(c2.props.riveAnimation, "Intro");
  assert.equal(c2.duration, 1.2);
});

test("ensureRiveClip shares pending init, preserves existing valid instance, and skips deleted clips", async () => {
  const code = slice("function riveMediaFailed(", "async function prepareRiveFrame(");
  let resolveRt = null;
  let made = 0;
  let destroyed = 0;
  const media = { id: "m1", kind: "rive", src: "/media/a.riv", width: 800, height: 450, duration: 2 };
  let liveClip = { id: "c1", kind: "rive", mediaId: "m1", props: {} };
  const runtime = {
    projectGen: 1,
    mediaAux: new Map([["m1", { riveFile: {}, riveCatalog: CAT }]]),
    riveInst: new Map(),
    rivePending: new Map(),
    sourceRive: null, sourceRiveFailed: null,
  };
  const api = new Function(
    "runtime", "state", "project", "riveRt", "lastDrawKey",
    "ensureRive", "fetch", "riveDelete", "riveCatalogFromFile", "riveResolveSelection",
    "riveClipSelKey", "riveSelectionKey", "riveNotifyFallback", "destroyRiveInst",
    "makeRiveInst", "grabRiveThumb", "getMedia", "getClip", "anyClip", "renderInspector", "riveCanvasSize",
    "noteActivity", "riveBindFieldsForArtboard", "applyRiveBindData", "seekAndPaintRive",
    "mediaTimeAt", "projectFps",
    `${code}\nreturn { ensureRiveClip, getRiveCanvas };`
  )(
    runtime, { dirtyTimeline: false, selId: null, libSelSrc: null }, { clips: [liveClip] },
    { rive: {}, failed: false }, "k",
    () => new Promise((r) => { resolveRt = r; }),
    async () => { throw new Error("should not fetch"); },
    () => {}, () => CAT, riveResolveSelection,
    (c) => riveSelectionKey(c.mediaId, "Main", "Intro"),
    riveSelectionKey, () => {}, () => { destroyed++; },
    () => { made++; return { canvas: { width: 800, height: 450 }, artboardName: "Main", animationName: "Intro" }; },
    async () => {},
    (id) => (id === media.id ? media : null),
    (id) => (liveClip && id === liveClip.id ? liveClip : null),
    (id) => (liveClip && id === liveClip.id ? liveClip : null),
    () => {}, riveCanvasSize, () => {}, () => [], () => {}, () => null, () => 0, () => 30,
  );

  // Two concurrent calls share one pending initialization
  const p1 = api.ensureRiveClip(liveClip);
  const p2 = api.ensureRiveClip(liveClip);
  assert.equal(p1, p2);
  assert.equal(api.getRiveCanvas(liveClip, 0), null);
  resolveRt();
  const [i1, i2] = await Promise.all([p1, p2]);
  assert.equal(i1, i2);
  assert.equal(made, 1);
  assert.equal(destroyed, 0);

  // Existing valid instance is preserved after await
  runtime.riveInst.clear();
  const keep = { mediaId: "m1", selKey: riveSelectionKey("m1", "Main", "Intro") };
  const p3 = api.ensureRiveClip(liveClip);
  runtime.riveInst.set("c1", keep);
  resolveRt();
  assert.equal(await p3, keep);
  assert.equal(made, 1);
  assert.equal(destroyed, 0);

  // Deleted clip while awaiting does not create an instance
  runtime.riveInst.clear();
  const staleRef = liveClip;
  const p4 = api.ensureRiveClip(staleRef);
  liveClip = null;
  resolveRt();
  assert.equal(await p4, null);
  assert.equal(made, 1);
  assert.equal(runtime.riveInst.size, 0);
});

test("insert and overwrite preserve source in offset for Rive while still requiring duration", () => {
  const ProjectOps = require("../project-ops");
  const makeDoc = () => ({
    name: "t", width: 1280, height: 720, fps: 30, revision: 1,
    tracks: [{ id: "V3", kind: "video" }, { id: "V1", kind: "video" }],
    media: [{ id: "m_r", name: "anim.riv", kind: "rive", src: "/media/anim.riv", duration: 2 }],
    clips: [],
  });

  // Still requires explicit duration
  assert.throws(
    () => ProjectOps.applyPatch(makeDoc(), [{ op: "insert", mediaId: "m_r", at: 0, in: 0.5 }]),
    /duration is required for rive/,
  );

  // Preserves `in` and allows duration past m.duration (loops / holds)
  const d1 = makeDoc();
  ProjectOps.applyPatch(d1, [{ op: "insert", mediaId: "m_r", at: 1, in: 0.75, duration: 5 }]);
  assert.equal(d1.clips[0].in, 0.75);
  assert.equal(d1.clips[0].duration, 5);

  const d2 = makeDoc();
  ProjectOps.applyPatch(d2, [{ op: "overwrite", mediaId: "m_r", at: 0, in: 1.25, duration: 4 }]);
  assert.equal(d2.clips[0].in, 1.25);
  assert.equal(d2.clips[0].duration, 4);
});

test("grabRiveThumb tries mid-animation if frame 0 is blank and skips saving an empty thumb", async () => {
  const code = slice("async function grabRiveThumb(", "/* ═════════════ AI BACKGROUND REMOVAL");
  const sought = [];
  let renderAlpha = 0;
  let renders = 0;
  const media = { id: "m_t", kind: "rive", src: "/media/intro.riv" };
  const runtime = {
    projectGen: 1,
    mediaAux: new Map([["m_t", { riveFile: {}, riveCatalog: CAT }]]),
  };
  const grab = new Function(
    "runtime", "riveRt", "ensureRive", "getMedia", "riveResolveSelection",
    "makeRiveInst", "seekAndPaintRive", "destroyRiveInst", "document", "renderBin", "state",
    `${code}\nreturn grabRiveThumb;`
  )(
    runtime, { rive: {} }, async () => {}, (id) => (id === media.id ? media : null),
    riveResolveSelection,
    () => ({ canvas: {} }),
    (_inst, t) => { sought.push(t); },
    () => {},
    {
      createElement: () => ({
        width: 0, height: 0,
        getContext: () => ({
          drawImage() {}, clearRect() {},
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, renderAlpha]) }),
        }),
        toDataURL: () => "data:image/jpeg;base64,ok",
      }),
    },
    () => { renders++; },
    { dirtyTimeline: false },
  );

  // Completely blank at both t=0 and mid-animation: thumb stays unset so the icon remains visible
  await grab(media);
  assert.deepEqual(sought, [0, 0.6]);
  assert.equal(runtime.mediaAux.get("m_t").thumb, undefined);
  assert.equal(renders, 0);

  // Blank at t=0, visible at mid-animation: saves the mid-animation thumb
  sought.length = 0;
  const grab2 = new Function(
    "runtime", "riveRt", "ensureRive", "getMedia", "riveResolveSelection",
    "makeRiveInst", "seekAndPaintRive", "destroyRiveInst", "document", "renderBin", "state",
    `${code}\nreturn grabRiveThumb;`
  )(
    runtime, { rive: {} }, async () => {}, (id) => (id === media.id ? media : null),
    riveResolveSelection,
    () => ({ canvas: {} }),
    (_inst, t) => { sought.push(t); renderAlpha = t > 0 ? 255 : 0; },
    () => {},
    {
      createElement: () => ({
        width: 0, height: 0,
        getContext: () => ({
          drawImage() {}, clearRect() {},
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, renderAlpha]) }),
        }),
        toDataURL: () => "data:image/jpeg;base64,ok",
      }),
    },
    () => { renders++; },
    { dirtyTimeline: false },
  );
  await grab2(media);
  assert.deepEqual(sought, [0, 0.6]);
  assert.equal(runtime.mediaAux.get("m_t").thumb, "data:image/jpeg;base64,ok");
  assert.equal(renders, 1);
});

test("Source monitor uses the clip's selected Rive animation length and preserves marks on Replace", () => {
  const winAndReplace = slice("function sourceInsertWindow() {", "/* Resolve (and cache) a media's real channel count");
  const durAndPersist = slice("function sourceMedia() {", "function clearSource()");
  const loadFns = slice("function loadSourceFromMedia(m, opts = {}) {", "function setSourceInMark(at)");
  const specFn = slice("function sourceRiveSpec(m) {", "async function ensureSourceRive(m)");
  const vehiclesCat = {
    defaultArtboard: "Car",
    artboards: [{
      name: "Car", width: 800, height: 450,
      animations: [
        { name: "idle", duration: 2, fps: 60, loop: 1 },
        { name: "curves", duration: 5, fps: 60, loop: 1 },
      ],
      stateMachines: [],
      bindings: null,
    }],
  };
  const m = { id: "m_veh", kind: "rive", name: "vehicles.riv", duration: 2, width: 800, height: 450 };
  const c = {
    id: "c_veh", kind: "rive", mediaId: "m_veh", track: "V3",
    start: 0, duration: 4, in: 0,
    props: { riveArtboard: "Car", riveAnimation: "curves" },
    keyframes: {},
  };
  const later = { id: "c_next", kind: "rive", mediaId: "m_veh", track: "V3", start: 4, duration: 3, in: 0, props: {}, keyframes: {} };
  const project = { media: [m], clips: [c, later] };
  const state = {
    playing: false, time: 0, dirtyTimeline: false,
    source: { mediaId: null, fromClipId: null, time: 0, in: null, out: null, playing: false },
  };
  const runtime = {
    mediaAux: new Map([["m_veh", { riveFile: {}, riveCatalog: vehiclesCat }]]),
    sourceMarks: new Map(),
    sourceEl: null,
    sourceRive: null,
    sourceRiveFailed: null,
  };
  const api = new Function(
    "project", "state", "runtime", "MIN_DUR",
    "getMedia", "getClip", "clipSpeed", "hasSpeedRamp", "clipEnd",
    "riveResolveSelection", "riveSelectionKey",
    "clamp", "pause", "pauseSource", "ensureSourceEl", "releaseSourceRive",
    "ensureSourceRive", "setMonitorMode", "updateSourceScrub", "seekSourceEl",
    "loadMediaMetadata", "loadSvgMedia", "mediaTimeAt", "toast", "toastLocked",
    "sourceEditTracks", "EDIT", "pruneSelection", "selectClip", "pushUndo",
    "isGroupLocked", "withLinked", "withoutLocked", "isEditTarget",
    "shiftKF", "scheduleSave", "ensurePlayheadVisible", "renderInspector",
    "lastDrawKey", "noteActivity",
    `${durAndPersist}\n${specFn}\n${loadFns}\n${winAndReplace}\nreturn { sourceDur, loadSourceFromClip, sourceInsertWindow, replaceSourceAtPlayhead };`
  )(
    project, state, runtime, 0.05,
    (id) => project.media.find((x) => x.id === id) || null,
    (id) => project.clips.find((x) => x.id === id) || null,
    () => 1, () => false, (x) => x.start + x.duration,
    riveResolveSelection, riveSelectionKey,
    (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
    () => {}, () => {}, () => null, () => {},
    async () => null, () => {}, () => {}, () => {},
    async () => {}, async () => {}, () => 0, () => {}, () => {},
    () => [true], {}, () => {}, () => {}, () => {},
    () => false, (xs) => xs, (xs) => xs, () => true,
    (kf) => kf, () => {}, () => {}, () => {},
    "", () => {},
  );

  // 4s clip on "curves" (5s) opens with a 5s Source, keeps playhead at 3.2s, and Replace keeps clip & later clips intact
  api.loadSourceFromClip(c, { time: 3.2 });
  assert.equal(api.sourceDur(), 5);
  assert.equal(state.source.time, 3.2);
  assert.deepEqual(api.sourceInsertWindow(), { m, inn: 0, duration: 4 });
  api.replaceSourceAtPlayhead();
  assert.equal(c.duration, 4);
  assert.equal(later.start, 4);

  // A looped Rive clip longer than its animation (8s on 5s "curves") also survives Replace unchanged
  c.duration = 8;
  later.start = 8;
  api.loadSourceFromClip(c, { time: 6.5 });
  assert.equal(api.sourceDur(), 8);
  assert.equal(state.source.time, 6.5);
  assert.deepEqual(api.sourceInsertWindow(), { m, inn: 0, duration: 8 });
  api.replaceSourceAtPlayhead();
  assert.equal(c.duration, 8);
  assert.equal(later.start, 8);

  // Clearing Out reverts Source length to the selected animation's natural duration (5s)
  state.source.out = null;
  assert.equal(api.sourceDur(), 5);

  // Before the .riv catalog loads (only default m.duration=2 known), a 4s clip still isn't chopped to 2s
  runtime.mediaAux.set("m_veh", { riveFile: null, riveCatalog: null });
  c.duration = 4;
  later.start = 4;
  api.loadSourceFromClip(c, { time: 3 });
  assert.equal(api.sourceDur(), 4);
  assert.equal(state.source.time, 3);
  api.replaceSourceAtPlayhead();
  assert.equal(c.duration, 4);
  assert.equal(later.start, 4);
});

test("onProjectSwitched and reloadMediaSource release Rive instances and File handles before dropping mediaAux", () => {
  const switchFn = slice("function onProjectSwitched() {", "function initProjectsUi()");
  const reloadFn = slice("function reloadMediaSource(m, oldSrc) {", "/** Point a media entry at another file.");
  const events = [];
  const fileA = { id: "fileA", delete() { events.push("del:fileA"); } };
  const fileB = { id: "fileB", delete() { events.push("del:fileB"); } };
  const instA = { mediaId: "m_a", name: "instA" };
  const instB = { mediaId: "m_b", name: "instB" };

  // 1) reloadMediaSource releases only the reloaded media's Rive instances, sourceRive, and File handle
  const runtime1 = {
    clipEls: new Map(),
    riveInst: new Map([["c_a", instA], ["c_b", instB]]),
    rivePending: new Map([["c_a", { mediaId: "m_a" }], ["c_b", { mediaId: "m_b" }]]),
    sourceRive: { mediaId: "m_a" },
    mediaAux: new Map([["m_a", { riveFile: fileA }], ["m_b", { riveFile: fileB }]]),
    wavePeaks: new Map(),
    audioBufs: new Map(),
  };
  const reloadMediaSource = new Function(
    "runtime", "state", "proxyStatus", "thumbVersion",
    "releaseClipEl", "destroyRiveInst", "releaseSourceRive", "riveDelete",
    "clearSource", "loadSourceFromMedia", "seekMediaWhilePaused",
    "loadMediaMetadata", "grabThumb", "ensureWave", "renderBin", "refreshProxyStatus",
    `${reloadFn}\nreturn reloadMediaSource;`
  )(
    runtime1, { source: { mediaId: "m_a" }, dirtyTimeline: false }, new Map(), new Map(),
    () => {},
    (inst) => events.push(`inst:${inst.name}`),
    () => { events.push("srcRive"); runtime1.sourceRive = null; },
    (f) => { if (f) f.delete(); },
    () => events.push("clearSource"),
    () => events.push("loadSource"),
    () => {},
    async () => {}, () => Promise.resolve(), () => {}, () => {}, () => {},
  );

  reloadMediaSource({ id: "m_a", kind: "rive", src: "/media/a.riv" });
  assert.deepEqual(events.slice(0, 3), ["inst:instA", "srcRive", "del:fileA"]);
  assert.equal(runtime1.riveInst.has("c_a"), false);
  assert.equal(runtime1.riveInst.has("c_b"), true);
  assert.equal(runtime1.rivePending.has("c_a"), false);
  assert.equal(runtime1.rivePending.has("c_b"), true);
  assert.equal(runtime1.mediaAux.has("m_a"), false);
  assert.equal(runtime1.mediaAux.has("m_b"), true);

  // 2) onProjectSwitched destroys all Rive instances and deletes all Rive Files before clearing mediaAux
  events.length = 0;
  const runtime2 = {
    projectGen: 1, saveTimer: null, saveFailed: false,
    undo: [], redo: [], seqUndo: new Map(), seqOpen: null,
    clipEls: new Map(),
    riveInst: new Map([["c_a", instA], ["c_b", instB]]),
    rivePending: new Map([["c_a", { mediaId: "m_a" }]]),
    mediaAux: new Map([["m_a", { riveFile: fileA }], ["m_b", { riveFile: fileB }], ["m_img", { img: {} }]]),
    sourceMarks: new Map([["m_a", { in: 0, out: 4 }]]),
    wavePeaks: new Map(),
  };
  const onProjectSwitched = new Function(
    "runtime", "state", "exportQueue", "proxyStatus",
    "renderQueue", "toast", "clearSource", "setSelection", "pause",
    "releaseClipEl", "destroyRiveInst", "riveDelete",
    `${switchFn}\nreturn onProjectSwitched;`
  )(
    runtime2, { compCtx: null }, [], new Map(),
    () => {}, () => {},
    () => events.push("clearSource"),
    () => {}, () => {}, () => {},
    (inst) => events.push(`inst:${inst.name}`),
    (f) => { if (f) f.delete(); },
  );

  onProjectSwitched();
  assert.deepEqual(events, ["clearSource", "inst:instA", "inst:instB", "del:fileA", "del:fileB"]);
  assert.equal(runtime2.riveInst.size, 0);
  assert.equal(runtime2.rivePending.size, 0);
  assert.equal(runtime2.mediaAux.size, 0);
  assert.equal(runtime2.sourceMarks.size, 0);
});
