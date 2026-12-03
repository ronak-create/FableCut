/* Fingers.

   The editor was built for a mouse: drags, right-click, double-click and HTML
   drag and drop. This script gives each a finger route and adds no edit of its
   own. It decides what a touch means, then calls (or feeds) the handler the
   mouse uses:

   - anywhere: a long press is the right-click (`contextmenu`), two quick taps
     are the double-click (`dblclick`), and a long press that then moves carries
     a draggable item to wherever a mouse could drop it;
   - on the timeline: one finger scrolls (with momentum), two zoom around
     themselves, a tap selects, a long press picks a clip up, the grips of the
     selected clip trim at once, and the view runs along at the edges.

   A mouse or a pen passes through untouched. Loaded after app.js and compact.js. */
(() => {
  "use strict";
  const sc = els.timelineScroll;
  const SLOP = 9;            // px a finger may wander and still be a tap
  const HOLD_MS = 430, TWICE_MS = 320;
  const EDGE = 46;           // px from the timeline's side where a drag makes it run
  const centred = () => tlCentred();
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch { } };
  const isText = (el) => !!(el && el.closest && el.closest("input:not([type=range]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true]"));

  /* ═══ Timeline ═══ */
  const pts = new Map();     // fingers on the timeline: pointerId → {x, y}
  let g = null;              // the gesture in hand: {kind: wait | scroll | pinch | edit | held | marquee}
  let glide = 0, holdTimer = 0, run = 0, feeding = false;
  let lastTap = { t: 0, x: 0, y: 0 };

  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
  function scrollBy(dx, dy) {
    if (dy) sc.scrollTop += dy;
    if (!dx) return;
    if (!centred()) { sc.scrollLeft += dx; return; }
    if (isSourceMode()) setMonitorMode("program");
    scrubTimeline(dx);
  }
  function startGlide(vx, vy) {   // px per ms
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(40, now - last); last = now;
      const before = centred() ? state.time : sc.scrollLeft, top = sc.scrollTop;
      scrollBy(vx * dt, vy * dt);
      const k = Math.pow(0.996, dt);
      vx *= k; vy *= k;
      const stuck = (centred() ? state.time : sc.scrollLeft) === before && sc.scrollTop === top;
      glide = Math.hypot(vx, vy) > 0.02 && !stuck ? requestAnimationFrame(step) : 0;
      noteActivity();
    };
    glide = requestAnimationFrame(step);
  }
  const two = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, d: Math.max(24, Math.abs(a.x - b.x), Math.hypot(a.x - b.x, a.y - b.y)) }; };

  /* An edit in progress: app.js listens on window for the moves. They are fed to it from here, so the
     view can run under a still finger and a row that grew under it can be allowed for. */
  const evt = (type, x, y) => new PointerEvent(type, { clientX: x, clientY: y + (g && g.dy || 0), pointerType: "touch", pointerId: 1, button: type === "pointermove" ? -1 : 0, bubbles: true });
  function feed(type, x, y) {
    feeding = true;
    try { window.dispatchEvent(evt(type, x, y)); } finally { feeding = false; }
  }
  const press = (target, x, y, extra) => ({ button: 0, target, clientX: x, clientY: y + (g && g.dy || 0), pointerType: "touch", pointerId: 1, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() { }, stopPropagation() { }, ...extra });

  function beginEdit(target, x, y, extra) {
    clearTimeout(holdTimer);
    Object.assign(g, { kind: "edit", x, y, moved: false });
    if (state.playing) pause();
    if (target === els.ruler) onRulerPointerDown(press(target, x, y, extra));
    else timelinePointerDown(press(target, x, y, extra));
    if (!state.gesture) { g = { kind: "done" }; return; }   // locked, or the press was all there was to it
    runAt = performance.now();
    run = requestAnimationFrame(runAlong);
  }
  let runAt = 0;
  /* near the sides the timeline runs along, faster the closer the finger is to the edge */
  function runAlong(now) {
    if (!g || g.kind !== "edit") return;
    run = requestAnimationFrame(runAlong);
    const dt = clamp(now - runAt, 0, 50); runAt = now;
    const r = sc.getBoundingClientRect();
    const left = g.x - r.left, right = r.right - g.x;
    const near = !g.moved ? 0 : left < EDGE ? -(EDGE - Math.max(0, left)) : right < EDGE ? EDGE - Math.max(0, right) : 0;
    if (!near) return;
    scrollBy(near / EDGE * 0.28 * dt, 0);   // at most 280 px a second
    feed("pointermove", g.x, g.y);
    noteActivity();
  }
  let bubble = null, lastSnap = "";
  function showBubble(x, y) {
    const c = getClip(state.selId);
    if (!c || !g || !g.side) { if (bubble) bubble.hidden = true; return; }
    if (!bubble) { bubble = document.createElement("div"); bubble.className = "m-bubble"; document.body.appendChild(bubble); }
    bubble.textContent = g.side === "move" ? fmt(c.start) : `${fmt(c.duration)}`;
    bubble.hidden = false;
    bubble.style.left = clamp(x, 44, window.innerWidth - 44) + "px";
    bubble.style.top = Math.max(60, y - 66) + "px";
    const snap = els.snapLine.classList.contains("hidden") ? "" : els.snapLine.style.left;
    if (snap && snap !== lastSnap) buzz(8);
    lastSnap = snap;
  }
  function endEdit(x, y) {
    cancelAnimationFrame(run);
    if (bubble) bubble.hidden = true;
    feed("pointerup", x, y);
    if (runtime.showEmptyTracks) { runtime.showEmptyTracks = false; state.dirtyTimeline = true; }
    if (self.FableCutCompact) FableCutCompact.refresh();
  }

  /* Held on a clip: it is picked up. Empty tracks open so it can go there; the rows above may push the
     clip's own row down, which the fed positions allow for (g.dy). */
  function pickUp() {
    if (!g || g.kind !== "wait") return;
    const t = g.target, div = t.closest && t.closest(".clip"), mk = t === els.ruler && markerAtRulerEvent({ clientX: g.x0, clientY: g.y0, pointerType: "touch" });
    if (!div && !mk) return;
    buzz(14);
    g.kind = "held";
    if (div) { div.classList.add("m-held"); g.div = div; const c = getClip(div.dataset.id); if (c && !state.selIds.has(c.id)) selectClip(c.id, runtime.selectMode ? { toggle: true } : undefined); g.id = c && c.id; }
  }
  function carryHeld(x, y) {
    if (!g.id) { beginEdit(els.ruler, g.x0, g.y0); g.side = null; return; }
    const row = () => els.tracks.querySelector(`[data-track="${getClip(g.id).track}"]`);
    if (centred()) {
      const top = row().getBoundingClientRect().top;
      runtime.showEmptyTracks = true;
      rebuildClips();
      const d = row().getBoundingClientRect().top - top, st = sc.scrollTop;
      sc.scrollTop += d;
      g.dy = d - (sc.scrollTop - st);
    }
    // the selection may have rebuilt the clips: the live element stands for the one that was pressed
    const live = els.tracks.querySelector(`.clip[data-id="${g.id}"]`);
    if (!live) return;
    const tool = state.tool;
    if (tool !== "slip" && tool !== "slide") state.tool = "select";
    beginEdit(live.querySelector(".clip-body") || live, g.x0, g.y0);
    state.tool = tool;
    if (g.kind === "edit") g.side = "move";
  }

  const grip = (t) => !runtime.selectMode && t.closest && t.closest(".clip.selected") && t.closest(".handle, .fade-grip, .vol-pt, .trans-dur-handle");

  /* An open menu or panel takes the whole screen's attention on a phone: a tap beside it closes it and
     does nothing else. (It closes through its own outside-press handler; here the tap stops counting.) */
  let dismiss = null;
  window.addEventListener("pointerdown", (e) => {
    dismiss = null;
    if (e.pointerType !== "touch" || !tlCentred() || !self.FableCutCompact) return;
    const open = [...document.querySelectorAll(FableCutCompact.modal.join(","))].filter((m) => m.getClientRects().length);
    if (open.length && !open.some((m) => m.contains(e.target))) { dismiss = e.pointerId; swallow = performance.now(); }
  }, true);
  // (document's own listeners have closed it by now; nothing below the body hears of this touch)
  document.body.addEventListener("pointerdown", (e) => { if (dismiss === e.pointerId) e.stopPropagation(); }, true);

  function down(e) {
    if (e.pointerType !== "touch") return;
    e.preventDefault(); e.stopPropagation();
    stopGlide();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g && (g.kind === "edit" || g.kind === "held" || g.kind === "marquee")) return;   // a second finger does not disturb an edit
    if (isTypingTarget(document.activeElement)) document.activeElement.blur();
    hideTrackCtxMenu();
    if (pts.size === 2) {
      clearTimeout(holdTimer);
      const p = two();
      g = { kind: "pinch", d0: p.d, pps0: state.pps, x: p.x, ids: [...pts.keys()] };
      return;
    }
    if (pts.size > 2) return;
    if (state.playing && centred()) pause();
    g = { kind: "wait", id0: e.pointerId, target: e.target, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: e.timeStamp, vx: 0, vy: 0 };
    const h = grip(e.target);
    if (h) {   // a grip moves at once, without a hold, but only when the finger does: a tap on one stays a tap
      g.grip = h.classList.contains("handle") ? "trim" : "other";
      return;
    }
    if (e.target === els.ruler && !centred() && !markerAtRulerEvent(e)) { beginEdit(els.ruler, e.clientX, e.clientY); return; }   // tablet: the ruler scrubs
    holdTimer = setTimeout(pickUp, HOLD_MS);
  }
  function zoomNow() {
    if (pts.size < 2) return;
    const q = two();
    setZoom(g.pps0 * q.d / g.d0, q.x);
    if (!centred()) sc.scrollLeft -= q.x - g.x;
    g.x = q.x;
  }
  function move(e) {
    if (feeding) return;
    const p = pts.get(e.pointerId);
    if (!p || !g) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    p.x = e.clientX; p.y = e.clientY;
    if (g.kind === "pinch") {
      if (pts.size < 2) return;
      // each finger reports on its own: one redraw of the clips a frame does for both
      if (!g.due) { const z = g; z.due = requestAnimationFrame(() => { z.due = 0; if (g === z) zoomNow(); }); }
      return;
    }
    if (e.pointerId !== g.id0) return;
    if (g.kind === "edit" || g.kind === "marquee") {
      if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 3) g.moved = true;
      g.x = e.clientX; g.y = e.clientY;
      feed("pointermove", g.x, g.y);
      showBubble(g.x, g.y);
      return;
    }
    const dx0 = e.clientX - g.x0, dy0 = e.clientY - g.y0;
    if (g.kind === "held") {
      if (Math.hypot(dx0, dy0) > 5) { carryHeld(e.clientX, e.clientY); if (g && g.kind === "edit") { g.moved = true; g.x = e.clientX; g.y = e.clientY; feed("pointermove", g.x, g.y); } }
      return;
    }
    if (g.kind === "wait" && g.grip) {
      if (Math.hypot(dx0, dy0) < 4) return;
      const side = g.grip === "trim" ? "trim" : null;
      beginEdit(g.target, g.x0, g.y0);
      if (g.kind === "edit") { g.side = side; g.moved = true; g.x = e.clientX; g.y = e.clientY; feed("pointermove", g.x, g.y); showBubble(g.x, g.y); }
      return;
    }
    if (g.kind === "wait" && Math.hypot(dx0, dy0) > SLOP) {
      clearTimeout(holdTimer);
      const across = Math.abs(dx0) >= Math.abs(dy0), clip = g.target.closest && g.target.closest(".clip");
      // Select mode: dragging over empty space draws a box
      if (runtime.selectMode && !clip && g.target !== els.ruler) {
        g.kind = "marquee";
        startMarquee(press(g.target, g.x0, g.y0, { shiftKey: true }));
        feed("pointermove", e.clientX, e.clientY);
        return;
      }
      const own = clip && clip.classList.contains("selected");
      // the selected clip's volume line moves up and down; Slip and Slide drag the selected clip sideways
      if (own && !across && g.target.closest(".vol-hit")) { beginEdit(g.target, g.x0, g.y0); if (g.kind === "edit") { g.moved = true; feed("pointermove", e.clientX, e.clientY); } return; }
      if (own && across && (state.tool === "slip" || state.tool === "slide")) { beginEdit(g.target, g.x0, g.y0); if (g.kind === "edit") { g.moved = true; feed("pointermove", e.clientX, e.clientY); } return; }
      g.kind = "scroll";
      g.axis = across ? "x" : "y";
      g.x = e.clientX; g.y = e.clientY; g.t = e.timeStamp;
      return;
    }
    if (g.kind !== "scroll") return;
    const dx = g.axis === "x" ? g.x - e.clientX : 0, dy = g.axis === "y" ? g.y - e.clientY : 0;
    const dt = Math.max(1, e.timeStamp - g.t);
    g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4;
    g.x = e.clientX; g.y = e.clientY; g.t = e.timeStamp;
    scrollBy(dx, dy);
  }
  function up(e) {
    if (feeding || !pts.has(e.pointerId)) return;
    if (g && g.due) { cancelAnimationFrame(g.due); g.due = 0; zoomNow(); }   // the last move counts too
    pts.delete(e.pointerId);
    e.stopPropagation();
    const was = g;
    if (!was) return;
    if (was.kind === "pinch" || was.kind === "done") {   // the second finger lifting is not a tap
      if (!pts.size) g = null;
      else if (was.kind === "pinch" && was.ids.includes(e.pointerId)) g = { kind: "done" };   // a third one (a palm) lifting changes nothing
      return;
    }
    if (e.pointerId !== was.id0) return;
    clearTimeout(holdTimer);
    if (was.div) was.div.classList.remove("m-held");
    // a cancelled touch (a call, a system gesture) ends an edit where it was, like letting go
    if (was.kind === "edit") { endEdit(was.x, was.y); g = null; return; }
    if (was.kind === "marquee") { feed("pointerup", e.clientX, e.clientY); g = null; return; }
    g = null;
    if (e.type === "pointercancel") return;
    if (was.kind === "scroll") { if (e.timeStamp - was.t < 60) startGlide(was.vx, was.vy); return; }
    if (was.kind === "held") { openMenuAt(was.target, e.clientX, e.clientY); return; }
    tap(was.target, e);
  }
  function openMenuAt(target, x, y) {
    // (rebuilt since? the clip now under that id)
    const id = target.closest && target.closest(".clip") && target.closest(".clip").dataset.id;
    const live = target.isConnected ? target : els.tracks.querySelector(`.clip[data-id="${id}"]`);
    if (live) live.dispatchEvent(new PointerEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: "touch" }));
  }
  function tap(target, e) {
    const again = e.timeStamp - lastTap.t < TWICE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 26;
    lastTap = { t: again ? 0 : e.timeStamp, x: e.clientX, y: e.clientY };
    if (target === els.ruler) {
      const mk = markerAtRulerEvent(e);
      if (mk) { if (again) openMarkerEditor(mk, e.clientX - 20, e.clientY + 10); else seekToMarker(mk); }
      return;
    }
    const div = target.closest && target.closest(".clip"), c = div && getClip(div.dataset.id);
    if (!c) {
      if (!runtime.selectMode) selectClip(null);
      if (!centred()) setTime(timeAtEvent(e));
      return;
    }
    if (again && !runtime.selectMode) {   // the double-click: open in Source, open a composition, remove a volume point
      const live = els.tracks.querySelector(`.clip[data-id="${c.id}"]`), t = target.isConnected ? target : live && live.querySelector(".clip-body");
      if (t) t.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
      return;
    }
    if (runtime.selectMode) { selectClip(c.id, { toggle: true }); return; }
    const mark = target.closest(".trans-mark"), key = target.closest(".clip-kf");
    if (key) { selectClip(c.id); setTime(c.start + (+key.dataset.t || 0)); return; }
    selectClip(c.id, mark ? { transFocus: mark.classList.contains("out") ? "out" : "in" } : undefined);
  }
  sc.addEventListener("pointerdown", down, { capture: true, passive: false });
  window.addEventListener("pointermove", move, { capture: true, passive: false });
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);

  /* ═══ The preview ═══
     A tap selects. One finger moves the selected item (or a handle, or whatever tool is picked); on anything
     else it pans a zoomed view and otherwise does nothing, so a swipe can't shove the background clip. Two
     fingers scale, turn and move the selected item when they are on it, and zoom the view when they are not. */
  const stage = els.monitorStage, mp = new Map();
  let m = null, passing = false, lastMon = { t: 0, x: 0, y: 0 };
  const monTool = () => {
    const c = getClip(state.selId);
    return isSourceMode() || runtime.anchorTool || trackUi.tool || colorState.pick || colorState.curvePick || colorState.qualPick ||
      drawingLayerMask(c) || maskEditing(c) || maskEditActive(c) || shapeEditActive(c);
  };
  const monItem = () => { const c = getClip(state.selId); return c && isVisualClip(c) && activeAt(c, state.time) && !state.exporting ? c : null; };
  /* on the selected item (reach: extra px on screen), or on one of its handles */
  function onItem(c, x, y, reach = 0) {
    const W = els.preview.width, H = els.preview.height, pt = canvasPt({ clientX: x, clientY: y }), b = clipBounds(c, evalProps(c, state.time), W, H), lp = toLocal(pt, b), r = reach * monScale();
    if (Math.abs(lp.x) <= b.hw + r && Math.abs(lp.y) <= b.hh + r) return true;
    const hd = overlayHandles(b, W, H), grab = monGrab(hd.hs * 1.8, { pointerType: "touch" });
    return [hd.rotate, ...hd.corners].some((h) => Math.hypot(pt.x - h.x, pt.y - h.y) <= grab);
  }
  const pair = () => { const [a, b] = [...mp.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
  function handOver(id, x, y) {   // the mouse's own handler takes this finger from here on
    passing = true;
    try { els.preview.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: "touch", button: 0, buttons: 1 })); } finally { passing = false; }
  }
  function beginTwo() {
    const q = pair(), c = monItem();
    if (canvasDrag) { m = { ...m, didMove: canvasDidMove }; endCanvasDrag({ pointerId: m.id, clientX: q.x, clientY: q.y }); }
    if (c && !monTool() && onItem(c, q.x, q.y, 24)) {
      if (isGroupLocked(c)) { toastLocked(); m = { kind: "none" }; return; }
      const pr = propsAtPlayhead(c);
      m = { kind: "shape", ids: [...mp.keys()].slice(0, 2), c: c.id, q, undone: !!m && m.didMove, x: +pr.x || 0, y: +pr.y || 0, scale: +pr.scale || 1, rot: +pr.rotation || 0, box: hasTextBox(c.props) ? [+c.props.boxW, +c.props.boxH, +pr.fontSize || 0] : null, at: null };
      return;
    }
    const cv = els.preview.getBoundingClientRect();
    if (state.viewZoom <= 1.001) monitorFitCache = { w: els.preview.offsetWidth, h: els.preview.offsetHeight };
    m = { kind: "view", ids: [...mp.keys()].slice(0, 2), q, z: state.viewZoom, rx: (q.x - cv.left) / cv.width, ry: (q.y - cv.top) / cv.height };
  }
  function moveTwo() {
    const q = pair();
    if (m.kind === "shape") {
      const c = getClip(m.c);
      if (!c) return;
      if (!m.undone) { pushUndo(); m.undone = true; }
      const k = q.d / m.q.d, cs = monScale();
      let turn = (q.a - m.q.a) * 180 / Math.PI;
      turn = ((turn + 540) % 360) - 180;
      let rot = m.rot + (Math.abs(turn) < 5 && !m.turned ? 0 : turn);   // a pinch is never perfectly straight
      if (Math.abs(turn) >= 5) m.turned = true;
      const sq = Math.round(rot / 90) * 90, hit = m.turned && Math.abs(rot - sq) < 4;
      if (hit) rot = sq;
      if (hit && m.at !== sq) buzz(8);
      m.at = hit ? sq : null;
      if (m.box) {
        c.props.boxW = +clamp(m.box[0] * k, 20, project.width * 3).toFixed(1);
        c.props.boxH = +clamp(m.box[1] * k, 16, project.height * 3).toFixed(1);
        if (m.box[2]) setAnimProp(c, "fontSize", Math.round(clamp(m.box[2] * k, 4, 2000)));
      } else setAnimProp(c, "scale", clamp(+(m.scale * k).toFixed(3), 0.05, 12));
      setAnimProp(c, "rotation", Math.round(rot));
      const d = screenDeltaToParent(c, (q.x - m.q.x) * cs, (q.y - m.q.y) * cs);
      setAnimProp(c, "x", Math.round(m.x + d.x));
      setAnimProp(c, "y", Math.round(m.y + d.y));
      noteActivity();
      return;
    }
    if (m.kind !== "view") return;
    const next = clamp(m.z * q.d / m.q.d, VIEW_ZOOM_MIN, maxViewZoom()), r = els.monitorScroll.getBoundingClientRect(), fit = monitorFitSize();
    if (next <= 1.03) { if (state.viewZoom > 1.001) { resetMonitorView(); monitorFitCache = { w: els.preview.offsetWidth, h: els.preview.offsetHeight }; } return; }
    state.viewZoom = next;
    const sx = q.x - r.left, sy = q.y - r.top;
    scheduleMonitorView(() => {
      void els.monitorScroll.scrollWidth;
      els.monitorScroll.scrollLeft = monitorViewPad.x + m0.rx * fit.w * next - sx;
      els.monitorScroll.scrollTop = monitorViewPad.y + m0.ry * fit.h * next - sy;
    });
    const m0 = m;
  }
  /* the same event again, as if Shift / Alt / Ctrl were down */
  function withKeys(e) {
    passing = true;
    try {
      els.preview.dispatchEvent(new PointerEvent(e.type, { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, pointerType: "touch",
        button: e.type === "pointermove" ? -1 : 0, buttons: e.type === "pointerup" ? 0 : 1, shiftKey: m.keys.shift, altKey: m.keys.alt, ctrlKey: m.keys.ctrl }));
    } finally { passing = false; }
  }
  /* Picking a spot (a colour, a point to track): the finger hides it, so a magnifier above the finger shows it,
     and the spot is taken where the finger lifts */
  const picking = () => colorState.pick || colorState.curvePick || colorState.qualPick || trackUi.tool === "point";
  let loupe = null;
  function showLoupe(x, y) {
    if (!loupe) { loupe = document.createElement("canvas"); loupe.className = "m-loupe"; loupe.width = loupe.height = 220; document.body.appendChild(loupe); }
    const cx = loupe.getContext("2d"), pt = canvasPt({ clientX: x, clientY: y }), s = 110 * monScale() / 3;   // three times as large
    cx.fillStyle = "#000"; cx.fillRect(0, 0, 220, 220);
    cx.drawImage(els.preview, pt.x - s / 2, pt.y - s / 2, s, s, 0, 0, 220, 220);
    cx.lineWidth = 4; cx.strokeStyle = "#000a"; cx.strokeRect(100, 100, 20, 20);
    cx.lineWidth = 2; cx.strokeStyle = "#fff"; cx.strokeRect(100, 100, 20, 20);
    loupe.hidden = false;
    loupe.style.left = clamp(x - 55, 6, window.innerWidth - 116) + "px";
    loupe.style.top = (y > 180 ? y - 150 : y + 46) + "px";
  }
  /* a key or handle of the selected clip's motion path (it may lie outside the clip itself) */
  function onPath(x, y) {
    const c = getClip(state.selId);
    if (!motionPathActive(c) || maskEditActive(c) || shapeEditActive(c)) return false;
    const pt = canvasPt({ clientX: x, clientY: y }), g = motionPathGeom(c, els.preview.width, els.preview.height, state.time), grab = monGrab(8, { pointerType: "touch" });
    const near = (q) => Math.hypot(q.x - pt.x, q.y - pt.y) <= grab, shown = (j, has) => has || (j === pathUi.key && pathUi.clip === c.id), last = g.keys.length - 1;
    return g.keys.some((k, j) => near(k.a) || (j < last && shown(j, k.hasOut) && near(k.o)) || (j > 0 && shown(j, k.hasIn) && near(k.i)));
  }
  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || passing || dismiss === e.pointerId || e.target.closest(".kf-graphs, #exportFrameOverlay, .vu-meter, button")) return;
    mp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mp.size === 1 && picking() && !isSourceMode()) {
      e.preventDefault(); e.stopPropagation();
      m = { kind: "pick", id: e.pointerId };
      showLoupe(e.clientX, e.clientY);
      return;
    }
    if (mp.size === 1 && (monTool() || onPath(e.clientX, e.clientY))) {   // pens, masks, pickers: the finger is the pointer…
      m = { kind: "tool", id: e.pointerId, x0: e.clientX, y0: e.clientY, pen: !!(maskUi.tool || shapeUi.tool || trackUi.tool || colorState.pick || colorState.curvePick || colorState.qualPick) };
      const k = self.FableCutCompact && FableCutCompact.mods;
      if (k && (k.shift || k.alt || k.ctrl)) { m.keys = { ...k }; e.preventDefault(); e.stopPropagation(); withKeys(e); }   // …with the keys held that the buttons stand for
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (mp.size === 2) { if (!m || (m.kind !== "tool" && m.kind !== "pick")) beginTwo(); return; }
    if (mp.size > 2) return;
    const c = monItem();
    m = { kind: "wait", id: e.pointerId, x0: e.clientX, y0: e.clientY, mine: !!c && onItem(c, e.clientX, e.clientY), sl: els.monitorScroll.scrollLeft, st: els.monitorScroll.scrollTop };
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (feeding || passing || !m || !mp.has(e.pointerId)) return;
    Object.assign(mp.get(e.pointerId), { x: e.clientX, y: e.clientY });
    if (m.kind === "tool" && m.keys && e.pointerId === m.id) { e.stopPropagation(); withKeys(e); return; }
    if (m.kind === "shape" || m.kind === "view") { e.stopPropagation(); if (m.ids.includes(e.pointerId) && m.ids.every((id) => mp.has(id))) moveTwo(); return; }
    if (e.pointerId !== m.id) return;
    if (m.kind === "pick") { e.stopPropagation(); showLoupe(e.clientX, e.clientY); return; }
    if (m.kind === "wait" && Math.hypot(e.clientX - m.x0, e.clientY - m.y0) > SLOP) {
      if (state.playing && m.mine) pause();
      if (m.mine) { m.kind = "drag"; handOver(m.id, m.x0, m.y0); } else m.kind = state.viewZoom > 1.001 ? "pan" : "none";
    }
    if (m.kind === "pan") { els.monitorScroll.scrollLeft = m.sl - (e.clientX - m.x0); els.monitorScroll.scrollTop = m.st - (e.clientY - m.y0); }
    if (m.kind === "pan" || m.kind === "none" || m.kind === "wait") e.stopPropagation();
  }, true);
  const monUp = (e) => {
    if (feeding || passing || !mp.delete(e.pointerId) || !m) return;
    const was = m;
    if (was.kind === "pick") {
      e.stopPropagation();
      if (e.pointerId !== was.id) return;
      loupe.hidden = true;
      m = null;
      const r = els.preview.getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (e.type === "pointerup" && inside) handOver(e.pointerId, e.clientX, e.clientY);   // (slid off the picture: nothing is picked)
      if (self.FableCutCompact) FableCutCompact.refresh();
      return;
    }
    if (was.kind === "tool" && e.pointerId === was.id) {
      if (was.keys) { e.stopPropagation(); withKeys(e); FableCutCompact.usedAddPoint(); }
      // two taps on a point: the double-click that removes it or makes it a corner (a pen's taps are its points)
      const still = Math.hypot(e.clientX - was.x0, e.clientY - was.y0) < SLOP, twice = still && !was.pen && e.timeStamp - lastMon.t < TWICE_MS && Math.hypot(e.clientX - lastMon.x, e.clientY - lastMon.y) < 30;
      lastMon = { t: twice ? 0 : e.timeStamp, x: e.clientX, y: e.clientY };
      m = null;
      if (twice && e.type === "pointerup") els.preview.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
      return;
    }
    if (was.kind === "shape" || was.kind === "view" || was.kind === "none") {
      e.stopPropagation();
      if (mp.size && was.ids && !was.ids.includes(e.pointerId)) return;   // a third finger (a palm) lifting changes nothing
      if (was.kind === "shape" && was.undone && mp.size) { scheduleSave(); renderInspector(); m = { kind: "none" }; }
      else if (was.ids && mp.size) m = { kind: "none" };
      if (!mp.size) m = null;
      return;
    }
    if (e.pointerId !== was.id) return;
    m = mp.size ? { kind: "none" } : null;
    if (was.kind !== "wait" || e.type === "pointercancel") return;
    e.stopPropagation();
    const again = e.timeStamp - lastMon.t < TWICE_MS && Math.hypot(e.clientX - lastMon.x, e.clientY - lastMon.y) < 30;
    lastMon = { t: again ? 0 : e.timeStamp, x: e.clientX, y: e.clientY };
    const hit = pickClipAt(canvasPt(e), els.preview.width, els.preview.height);
    if (again) {
      if (hit && hit.kind === "text" && hit.id === state.selId && self.FableCutCompact && monCompact()) { FableCutCompact.editText(); return; }
      if (state.viewZoom > 1.001) { resetMonitorView(); return; }
    }
    if (runtime.selectMode && hit) selectClip(hit.id, { toggle: true });
    else if (!hit) { if (!runtime.selectMode) selectClip(null); } else if (hit.id !== state.selId) selectClip(hit.id);
  };
  window.addEventListener("pointerup", monUp, true);
  window.addEventListener("pointercancel", monUp, true);

  /* ═══ Everywhere else: long press, double tap, carrying ═══ */
  let p = null;              // one finger down outside the timeline
  let swallow = 0;           // a click that belongs to a long press already dealt with
  let lastClick = { t: 0, el: null };
  let ours = false;          // an event made here, not the browser's
  const outside = (t) => t && t.closest && !sc.contains(t) && !stage.contains(t);

  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || dismiss === e.pointerId) {   // a mouse button on a touch laptop doesn't end a carry
      if (p && !p.carry) { clearTimeout(p.timer); if (p.item) p.item.classList.remove("m-held"); p = null; }
      return;
    }
    if (p && e.pointerId !== p.id) { clearTimeout(p.timer); if (!p.carry) p = null; return; }
    if (!outside(e.target) || isText(e.target) || e.target.closest("input[type=range], canvas, a[href]")) { p = null; return; }
    p = { id: e.pointerId, target: e.target, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, item: e.target.closest("[draggable=true]") };
    p.timer = setTimeout(held, HOLD_MS + 40);
  }, true);
  /* names and labels whose double-click renames or resets them: a hold does it too */
  const HOLD_TWICE = ".mix-strip.bus .mix-name, [data-greset], [data-wreset]";
  function held() {
    if (!p) return;
    p.held = true;
    if (p.item) { buzz(14); p.item.classList.add("m-held"); return; }   // moving carries it, letting go opens its menu
    const name = p.target.closest(HOLD_TWICE);
    if (menuFor(p)) { buzz(14); swallow = performance.now(); }
    else if (name) { buzz(14); swallow = performance.now(); name.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })); }
    p = null;   // nothing to carry here
  }
  function menuFor(q) {
    if (!q.target.isConnected) return false;
    ours = true;
    const ev = new PointerEvent("contextmenu", { bubbles: true, cancelable: true, clientX: q.x, clientY: q.y, pointerType: "touch" });
    try { q.target.dispatchEvent(ev); } finally { ours = false; }
    return ev.defaultPrevented;
  }
  document.addEventListener("pointermove", (e) => {
    if (!p || e.pointerId !== p.id || feeding) return;
    p.x = e.clientX; p.y = e.clientY;
    const far = Math.hypot(p.x - p.x0, p.y - p.y0);
    if (!p.held) { if (far > SLOP) { clearTimeout(p.timer); p = null; } return; }
    if (!p.carry && far > 6) startCarry();
    if (p && p.carry) moveCarry();
  }, true);
  const endPress = (e) => {
    if (dismiss === e.pointerId) { swallow = performance.now(); return; }
    if (!p || e.pointerId !== p.id || feeding) return;
    clearTimeout(p.timer);
    const q = p; p = null;
    if (q.item) q.item.classList.remove("m-held");
    if (q.carry) { if (e.type === "pointerup") { q.x = e.clientX; q.y = e.clientY; } endCarry(q, e.type === "pointerup"); swallow = performance.now(); return; }
    const fold = q.item && q.item.closest(".bin-folder");
    if (q.held && e.type === "pointerup" && fold && self.FableCutCompact) { FableCutCompact.folderMenu(q.x, q.y, fold.dataset.folderId); swallow = performance.now(); return; }
    if (q.held && e.type === "pointerup" && menuFor(q)) swallow = performance.now();
  };
  document.addEventListener("pointerup", endPress, true);
  document.addEventListener("pointercancel", endPress, true);
  // a held finger that then moves is carrying, not scrolling the list
  document.addEventListener("touchmove", (e) => { if (p && p.held && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });

  /* Carrying: the events a mouse drag makes, with a real DataTransfer, so every drop target works as it is */
  function drag(type, target, dt, x, y) {
    const ev = new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt });
    target.dispatchEvent(ev);
    return ev.defaultPrevented;
  }
  function startCarry() {
    const dt = new DataTransfer();
    ours = true;
    try { if (drag("dragstart", p.item, dt, p.x, p.y)) { p = null; return; } } finally { ours = false; }
    const name = (p.item.querySelector(".bin-name, .bin-folder-name") || p.item).textContent.trim().slice(0, 40);
    const ghost = document.createElement("div"), th = p.item.querySelector(".bin-thumb");
    ghost.className = "m-ghost";
    if (th) { const t = th.cloneNode(true); t.className = "m-ghost-pic " + th.className; ghost.appendChild(t); }
    ghost.appendChild(document.createTextNode(name));
    document.body.appendChild(ghost);
    p.carry = { dt, ghost, over: null };
    // the sheet covers the timeline, so it gives way at once; with folders to move between, when the finger leaves it
    const open = tlCentred() && self.FableCutCompact && FableCutCompact.sheet, folders = state.binTab === "project" && project.folders.length;
    p.carry.sheetTop = open && folders ? document.querySelector(".m-head").getBoundingClientRect().top : null;
    if (open && !folders) FableCutCompact.closeSheet();
    runtime.showEmptyTracks = true; state.dirtyTimeline = true;
  }
  /* what is under the finger, and whether it takes the thing carried */
  function overCarry(q) {
    const c = q.carry, el = document.elementFromPoint(q.x, q.y);
    if (el !== c.over) { if (c.over && c.over.isConnected) drag("dragleave", c.over, c.dt, q.x, q.y); c.over = el; if (el) drag("dragenter", el, c.dt, q.x, q.y); }
    c.ok = !!el && drag("dragover", el, c.dt, q.x, q.y);
  }
  function moveCarry() {
    const c = p.carry;
    if (c.sheetTop != null && p.y < c.sheetTop + 10) { FableCutCompact.closeSheet(); c.sheetTop = null; }
    c.ghost.style.transform = `translate(${p.x - 30}px, ${p.y - 76}px)`;
    overCarry(p);
    c.ghost.classList.toggle("ok", c.ok);
    const r = sc.getBoundingClientRect();
    if (p.y > r.top && p.y < r.bottom) { if (p.x < r.left + 26) scrollBy(-8, 0); else if (p.x > r.right - 26) scrollBy(8, 0); }
  }
  function endCarry(q, drop) {
    const c = q.carry;
    c.ghost.remove();
    runtime.showEmptyTracks = false; state.dirtyTimeline = true;
    if (drop) overCarry(q);   // asked again where the finger lifted: the last move may have been elsewhere
    if (drop && c.ok) drag("drop", c.over, c.dt, q.x, q.y);
    else if (c.over && c.over.isConnected) drag("dragleave", c.over, c.dt, q.x, q.y);
    if (q.item.isConnected) drag("dragend", q.item, c.dt, q.x, q.y);
  }

  /* The browser's own versions of these, where it has them, would do everything twice */
  const fromFinger = (e) => e.pointerType === "touch" || (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents);
  window.addEventListener("contextmenu", (e) => {
    if (ours || !e.isTrusted || !fromFinger(e) || isText(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  window.addEventListener("dragstart", (e) => { if (e.isTrusted && p) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener("dblclick", (e) => { if (e.isTrusted && fromFinger(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener("click", (e) => {
    if (!e.isTrusted || !fromFinger(e)) return;
    if (performance.now() - swallow < 500) { swallow = 0; e.preventDefault(); e.stopImmediatePropagation(); return; }
    const lab = e.target.closest && e.target.closest("label");
    if (!outside(e.target) || isText(e.target) || e.target.closest("button, summary") || (lab && lab.control)) { lastClick.t = 0; return; }
    const again = e.timeStamp - lastClick.t < TWICE_MS && lastClick.el === e.target;
    lastClick = { t: again ? 0 : e.timeStamp, el: e.target };
    if (again) e.target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
  }, true);

  /* ═══ Panels ═══ */
  /* Sliders. The browser moves the thumb to wherever it is touched, so scrolling a panel changed whatever
     was under the finger. Here a slider moves with the finger, from where it was, and only once the finger
     goes sideways; up and down scrolls. A mixer fader
     does the same up and down, and sideways scrolls the strips. */
  let sl = null;
  document.addEventListener("touchstart", (e) => {
    const el = e.target, q = e.touches[0];
    if (sl && sl.ended) sl = null;
    if (!el || el.tagName !== "INPUT" || el.type !== "range" || el.disabled || e.touches.length !== 1) return;
    const r = el.getBoundingClientRect(), up = el.classList.contains("mix-fader");
    sl = { el, id: q.identifier, up, x: q.clientX, y: q.clientY, v: +el.value, cur: el.value, w: Math.max(40, (up ? r.height : r.width) - 16) };
  }, { capture: true, passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!sl || sl.ended || sl.dead) return;
    const q = [...e.touches].find((t) => t.identifier === sl.id);
    if (!q) return;
    const dx = q.clientX - sl.x, dy = q.clientY - sl.y;
    if (!sl.go) {
      if (Math.hypot(dx, dy) < 7) return;
      if (sl.up ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > Math.abs(dx)) { sl.dead = true; return; }
      sl.go = true; sl.x = q.clientX; sl.y = q.clientY;
      sl.el.focus({ preventScroll: true });   // what arms the panel's one undo step per drag
      return;
    }
    if (e.cancelable) e.preventDefault();
    const min = +sl.el.min || 0, max = sl.el.max === "" ? 100 : +sl.el.max;
    sl.el.value = sl.v + (sl.up ? sl.y - q.clientY : q.clientX - sl.x) / sl.w * (max - min);
    if (sl.el.value === sl.cur) return;
    sl.cur = sl.el.value;
    sl.el.dispatchEvent(new Event("input", { bubbles: true }));
  }, { capture: true, passive: false });
  let slTap = { t: 0, el: null };
  const slEnd = (e) => {
    if (!sl || sl.ended || ![...e.changedTouches].some((t) => t.identifier === sl.id)) return;   // another finger lifting doesn't end it
    const s = sl;
    s.ended = true;
    // a tapped slider gets no click from the browser, so its double-click (reset) is counted here
    if (!s.go && !s.dead && e.type === "touchend") {
      const twice = slTap.el === s.el && e.timeStamp - slTap.t < TWICE_MS;
      slTap = { t: twice ? 0 : e.timeStamp, el: s.el };
      if (twice) s.el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: s.x, clientY: s.y }));
      if (twice) s.cur = s.el.value;
    }
    if (s.go) { s.el.dispatchEvent(new Event("change", { bubbles: true })); s.el.blur(); }
    setTimeout(() => { if (sl === s) sl = null; }, 120);   // the browser's own change event may still come
  };
  document.addEventListener("touchend", slEnd, true);
  document.addEventListener("touchcancel", slEnd, true);
  for (const ev of ["input", "change"]) window.addEventListener(ev, (e) => {
    if (!sl || !e.isTrusted || e.target !== sl.el) return;
    e.stopImmediatePropagation();
    sl.el.value = sl.cur;
  }, true);

  /* Color wheels and the curve editor fill the sheet, so a swipe over them scrolls it. A wheel turns when the
     finger starts on its dot; a curve bends when it starts on a point or on the line itself. */
  let cd = null;
  function discDot(cv) {
    const c = getClip(state.selId), w = cv.dataset.wdisc, r = cv.getBoundingClientRect(), R = r.width / 2;
    if (!c) return null;
    const g = Color.fullGrade(targetGrade(c))[w], [cb, cr] = Color.rgbToWheel(g[0], g[1], g[2]);
    return { x: r.left + R + cb / WHEEL_RIM[w] * R, y: r.top + r.height / 2 - cr / WHEEL_RIM[w] * R };
  }
  function onCurve(cv, x, y) {
    const c = getClip(state.selId), q = cv._map, r = cv.getBoundingClientRect(), tab = colorState.curveTab;
    if (!c || !q) return false;
    const pts = curvePoints(c, tab, colorState.curveCh), at = (u, v) => Math.hypot(r.left + q.X(u) / q.dpr - x, r.top + q.Y(v) / q.dpr - y);
    const u = q.toData(x - r.left, y - r.top)[0], span = curveSpec(tab).xMax, line = (d) => { const w = clamp(u + d * span, 0, span); return at(w, curveValueAt(pts, tab, w)); };
    return pts.some(([a, v]) => at(a, v) < 22) || [-.05, -.025, 0, .025, .05].some((d) => line(d) < 22);
  }
  els.colorPage.addEventListener("pointerdown", (e) => {
    const cv = e.pointerType === "touch" && !passing && e.target.closest("[data-wdisc], [data-cved]");
    if (!cv) return;
    const dot = cv.dataset.wdisc && discDot(cv);
    const on = cv.dataset.wdisc ? !!dot && Math.hypot(dot.x - e.clientX, dot.y - e.clientY) < 34 : onCurve(cv, e.clientX, e.clientY);
    cd = { id: e.pointerId, on, curve: !cv.dataset.wdisc, cv, x: e.clientX, y: e.clientY };
    if (!on) e.stopPropagation();
  }, true);
  document.addEventListener("touchmove", (e) => { if (cd && cd.on && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
  els.colorPage.addEventListener("pointerup", (e) => {
    if (!cd || e.pointerId !== cd.id || passing) return;
    const q = cd;
    cd = null;
    if (q.on || !q.curve || Math.hypot(e.clientX - q.x, e.clientY - q.y) > SLOP) return;
    const send = (type) => q.cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: q.x, clientY: q.y, pointerId: q.id, pointerType: "touch", button: 0, buttons: type === "pointerdown" ? 1 : 0 }));
    passing = true;
    q.cv.setPointerCapture = () => { };   // the finger is already lifting: there is nothing left to capture
    try { send("pointerdown"); send("pointerup"); } finally { passing = false; delete q.cv.setPointerCapture; }
  }, true);
  els.colorPage.addEventListener("pointercancel", () => { cd = null; }, true);

  /* Transcript: a tap goes to a word. Hold a word and drag to select a run; afterwards its first and last word
     (they show a grip) move when dragged, like selected text anywhere on a phone */
  let ts = null;
  const wordAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest && el.closest(".tr-body .tw"); };
  const selectWords = (a, b) => { trState.anchor = a; trState.sel = { i: Math.min(a, b), j: Math.max(a, b) }; paintTranscriptMarks(); };
  els.transcriptPage.addEventListener("pointerdown", (e) => {
    const w = e.pointerType === "touch" && e.target.closest(".tw");
    if (ts) { clearTimeout(ts.timer); ts = null; }
    if (!w) return;
    const k = +w.dataset.k, s = trState.sel;
    ts = { id: e.pointerId, k, x: e.clientX, y: e.clientY, anchor: k, go: false };
    if (s && s.j > s.i && (k === s.i || k === s.j)) { ts.anchor = k === s.i ? s.j : s.i; ts.go = true; }
    else ts.timer = setTimeout(() => { if (!ts) return; ts.go = ts.picked = true; buzz(14); selectWords(ts.k, ts.k); }, HOLD_MS);
  }, true);
  document.addEventListener("touchmove", (e) => { if (ts && ts.go && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
  document.addEventListener("pointermove", (e) => {
    if (!ts || e.pointerId !== ts.id) return;
    if (!ts.go) { if (Math.hypot(e.clientX - ts.x, e.clientY - ts.y) > SLOP) { clearTimeout(ts.timer); ts = null; } return; }
    const body = trState.el.body, r = body.getBoundingClientRect();
    if (e.clientY > r.bottom - 26) body.scrollTop += 9; else if (e.clientY < r.top + 26) body.scrollTop -= 9;
    const w = wordAt(e.clientX, e.clientY);
    if (w && +w.dataset.k !== ts.at) { ts.at = +w.dataset.k; ts.picked = true; selectWords(ts.anchor, ts.at); }
  }, true);
  for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, (e) => {
    if (!ts || e.pointerId !== ts.id) return;
    clearTimeout(ts.timer);
    if (ts.picked) swallow = trTap = performance.now();   // the tap the browser still reports is not a tap on a word
    ts = null;
  }, true);
  let trTap = 0;
  els.transcriptPage.addEventListener("mousedown", (e) => { if (performance.now() - trTap < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  /* A slider's number: tap it and type */
  document.addEventListener("click", (e) => {
    const val = e.target.closest && e.target.closest(".insp-row .val"), rowEl = val && val.closest(".insp-row");
    const range = rowEl && rowEl.querySelector("input[type=range]");
    if (!range || range.disabled || !fromFinger(e)) return;
    const inp = document.createElement("input"), r = val.getBoundingClientRect();
    inp.type = "text"; inp.inputMode = "decimal"; inp.className = "m-val"; inp.value = String(+range.value);
    inp.setAttribute("aria-label", "Value");
    inp.style.width = Math.max(64, r.width + 16) + "px";
    val.hidden = true; val.after(inp);
    inp.focus(); inp.select();
    let done = false;
    const close = (keep) => {
      if (done) return;
      done = true;
      const v = parseFloat(inp.value.replace(",", "."));
      inp.remove(); val.hidden = false;
      if (!keep || !Number.isFinite(v) || v === +range.value || !range.isConnected) return;
      range.focus({ preventScroll: true });
      range.value = v;
      for (const t of ["input", "change"]) range.dispatchEvent(new Event(t, { bubbles: true }));
      range.blur();
    };
    inp.addEventListener("keydown", (k) => { k.stopPropagation(); if (k.key === "Enter") close(true); else if (k.key === "Escape") close(false); });
    inp.addEventListener("blur", () => close(true));
  });

  /* Hold on a property's name: what Shift+click and Ctrl+click on it do */
  els.inspector.addEventListener("contextmenu", (e) => {
    const lab = ours && e.target.closest("label.insp-reset[data-reset]");
    if (!lab) return;
    e.preventDefault();
    const keys = lab.dataset.reset.split(",").map((s) => s.trim()).filter(Boolean), menu = document.createElement("div");
    menu.className = "ctx-menu";
    const add = (text, all) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ctx-item"; b.textContent = text;
      b.addEventListener("click", () => { hideTrackCtxMenu(); if (isGroupLocked(getClip(state.selId))) toastLocked(); else applyInspectorReset(keys, all); });
      menu.appendChild(b);
    };
    const c = getClip(state.selId), here = keys.some((k) => kfAtPlayhead(c, k)), any = keys.some((k) => c && c.keyframes && c.keyframes[k]);
    add(here ? "Remove the keyframe at the playhead" : any ? "Reset it at the playhead" : `Reset ${lab.textContent.trim()}`, !any);
    if (any) add("Reset it and clear all its keyframes", true);
    showPopover(menu, e.clientX, e.clientY);
  });

  /* The on-screen keyboard covers the bottom of the page without resizing it: the open sheet moves up above
     it and the field in use scrolls into view */
  const vv = window.visualViewport;
  function keyboard() {
    const el = document.activeElement, app = $("app");
    const gap = isText(el) && el.tagName !== "SELECT" && monCompact() ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    const up = gap > 120 ? gap : 0;
    if ((parseInt(app.style.getPropertyValue("--m-kb")) || 0) === up) return;
    if (up) app.style.setProperty("--m-kb", up + "px"); else app.style.removeProperty("--m-kb");
    document.documentElement.style.setProperty("--m-kb-page", up + "px");
    if (up) requestAnimationFrame(() => el.scrollIntoView({ block: "center" }));
  }
  if (vv) { vv.addEventListener("resize", keyboard); vv.addEventListener("scroll", keyboard); document.addEventListener("focusout", () => setTimeout(keyboard, 80)); }

  /* Holding a frame-step button keeps stepping */
  for (const id of ["btnBack", "btnFwd"]) {
    const b = $(id);
    let t = 0;
    const stop = () => { clearTimeout(t); clearInterval(t); t = 0; };
    b.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      stop();
      t = setTimeout(() => { swallow = performance.now() + 1e6; t = setInterval(() => stepTransport(id === "btnFwd" ? 1 : -1), 70); }, 380);
    });
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, () => { if (swallow > performance.now()) swallow = performance.now(); stop(); });
  }
})();
