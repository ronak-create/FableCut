/* The compact editor: what phones and tablets see around the same panels.

   layout.js says which layout is on; compact.css arranges the page for it.
   This script adds the few things desktop has no need for: undo / redo
   buttons, a tool bar that follows the selection, and the sheet that shows
   one panel at a time. The panels themselves are the desktop ones, left where
   they are in the page, so a field keeps its text and focus when the layout
   changes. Every button here calls the function or clicks the control desktop
   uses: there is one way to do each edit. On a desktop layout nothing here shows.

   Loaded after app.js, whose top-level names it uses. */
(() => {
  "use strict";
  const L = self.FableCutLayout, app = document.getElementById("app");
  if (!L || !app) return;
  const phone = () => L.mode === "phone";
  const compact = () => L.mode !== "desktop";

  /* ── Icons: 16-unit grid, 1.4 stroke, like the rest of the editor's ── */
  const P = {
    back: "M10 3 5 8l5 5", down: "M3 5.5 8 10.5l5-5", close: "M3.5 3.5l9 9M12.5 3.5l-9 9", check: "M3 8.5l3.3 3.3L13 4.5",
    undo: "M5.5 3 2.5 6l3 3M2.5 6h6.7a3.6 3.6 0 0 1 0 7.2H6.5", redo: "M10.5 3l3 3-3 3M13.5 6H6.8a3.6 3.6 0 0 0 0 7.2h2.7",
    media: "M1.75 3h12.5v10H1.75zM4.75 3v10M11.25 3v10M1.75 6.3h3M1.75 9.7h3M11.25 6.3h3M11.25 9.7h3",
    audio: "M6 12V3.6l7-1.4v8.6M6 12a1.8 1.8 0 1 1-3.6 0A1.8 1.8 0 0 1 6 12M13 10.8a1.8 1.8 0 1 1-3.6 0a1.8 1.8 0 0 1 3.6 0",
    text: "M3 4.6V3h10v1.6M8 3v10M6.2 13h3.6", shapes: "M2 2.2h7v7H2zM14 10.2a3.8 3.8 0 1 1-7.6 0a3.8 3.8 0 0 1 7.6 0",
    words: "M1.75 3.2h12.5v9.6H1.75zM4 10h3.6M9.4 10H12M4 7.2h1.8M7.6 7.2H12",
    adjust: "M2 4.5h6.6M12.4 4.5H14M2 11.5h1.6M7.4 11.5H14M12.4 4.5a1.9 1.9 0 1 1-3.8 0a1.9 1.9 0 0 1 3.8 0M7.4 11.5a1.9 1.9 0 1 1-3.8 0a1.9 1.9 0 0 1 3.8 0",
    marker: "M8 1.8 12.8 6.6 8 11.4 3.2 6.6zM8 11.4v3", range: "M3 2.5v11M13 2.5v11M5.2 8h5.6M6.8 6.2 5.2 8l1.6 1.8M9.2 6.2 10.8 8 9.2 9.8",
    canvas: "M4.5 1.5v10h10M1.5 4.5h10v10", mixer: "M3.5 2v12M8 2v12M12.5 2v12M2 9.5h3M6.5 5h3M11 10.8h3",
    color: "M11.2 5.8a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 0 1 6.4 0M8.8 10a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 0 1 6.4 0M13.6 10a3.2 3.2 0 1 1-6.4 0a3.2 3.2 0 0 1 6.4 0",
    list: "M1.75 3.25h12.5M1.75 8h8.5M1.75 12.75h10.5", all: "M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z",
    split: "M8 1.5v13M5.2 5.2 2.4 8l2.8 2.8M10.8 5.2 13.6 8l-2.8 2.8", trash: "M2.5 4h11M6 4V2.2h4V4M3.8 4l.7 9.8h7L12.2 4M6.6 6.5v4.8M9.4 6.5v4.8",
    trimIn: "M6 3H3v10h3M13.2 8H7M9.4 5.6 7 8l2.4 2.4", trimOut: "M10 3h3v10h-3M2.8 8H9M6.6 5.6 9 8l-2.4 2.4",
    edit: "M2.8 13.2l.7-3.1 7.3-7.3 2.4 2.4-7.3 7.3zM9.2 4.4l2.4 2.4", volume: "M2 6v4h2.4L8 13V3L4.4 6zM10.2 5.8a3 3 0 0 1 0 4.4M12.2 3.8a6 6 0 0 1 0 8.4",
    speed: "M2.6 12a6.2 6.2 0 1 1 10.8 0M8 10.2 11 6.4M8 10.2v.1", filter: "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0M8 2v12M8 5l4.8-.8M8 8h6M8 11l4.8.8",
    animate: "M4 4.6 6.4 7 4 9.4 1.6 7zM12 6.6 14.4 9 12 11.4 9.6 9zM6.4 7.4 9.6 8.6", mask: "M2 3h12v10H2zM10.8 8a2.8 2.8 0 1 1-5.6 0a2.8 2.8 0 0 1 5.6 0",
    trans: "M2 3.5 7 8l-5 4.5zM14 3.5 9 8l5 4.5z", cutout: "M8 8.2a2.6 2.6 0 1 0 0-5.2a2.6 2.6 0 0 0 0 5.2M3.2 13.6a4.9 4.9 0 0 1 9.6 0M1.5 4V1.5H4M12 1.5h2.5V4",
    track: "M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3M10.6 8a2.6 2.6 0 1 1-5.2 0a2.6 2.6 0 0 1 5.2 0", source: "M1.75 3h12.5v8H1.75zM5 14h6M8 11v3M6.8 5.2v3.6L10 7z",
    select: "M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3M5.4 8.2l1.9 1.9 3.5-3.9", view: "M1.5 4.5v7M14.5 4.5v7M4 8h8M5.8 6.2 4 8l1.8 1.8M10.2 6.2 12 8l-1.8 1.8",
    snap: "M3.5 2.5V8a4.5 4.5 0 0 0 9 0V2.5M3.5 5.2h2.6M9.9 5.2h2.6M6.1 2.5V8a1.9 1.9 0 0 0 3.8 0V2.5", scopes: "M1.75 2.5h12.5v11H1.75zM4 11V8.5M6.6 11V5.5M9.3 11V7M12 11V4.5",
    style: "M2.5 12.5 6 3.5l3.5 9M3.7 9.5h4.6M11 5.5l2.5 0M12.25 4.2v2.6M11.2 11.5h2.6", ripple: "M2 3.5h4v9H2zM13.5 8H8M10.2 5.8 8 8l2.2 2.2",
    clip: "M1.75 4.5h12.5v7H1.75zM5 4.5v7M11 4.5v7", plus: "M8 3v10M3 8h10", prevKey: "M9.5 4 5.5 8l4 4M3 4v8", nextKey: "M6.5 4l4 4-4 4M13 4v8",
  };
  const dots = `<svg class="m-ico" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 6.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 0 0 0-2.8M8 6.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 0 0 0-2.8M13 6.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 0 0 0-2.8"/></svg>`;
  const ico = (n) => n === "more" ? dots
    : `<svg class="m-ico" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" d="${P[n] || P.clip}"/></svg>`;
  const make = (tag, cls, html = "") => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
  const button = (cls, icon, label, run, text) => {
    const b = make("button", cls, ico(icon) + (text ? `<span>${text}</span>` : ""));
    b.type = "button"; b.setAttribute("aria-label", label);
    b.addEventListener("click", run);
    return b;
  };

  /* ── Top bar: back, name, undo, redo, more, export ── */
  const topbar = app.querySelector(".topbar");
  // the button on the left of the desktop top bar that leaves the project (a hosted editor may add its own)
  const leave = () => topbar.querySelector(":scope > button:not(.m-btn):not(.hidden)");
  // (inside a composition it steps out of it, as Esc does)
  const back = button("m-btn m-back", "back", "Projects", () => { if (state.compCtx) { exitComp(1); refresh(); return; } const b = leave(); if (b) b.click(); });
  const nameEl = make("span", "m-name");
  const bUndo = button("m-btn", "undo", "Undo", () => undo()), bRedo = button("m-btn", "redo", "Redo", () => redo());
  const bMore = button("m-btn m-more", "more", "More", () => toggleSheet("more"));
  const bExport = make("button", "btn primary m-export", "Export");
  bExport.type = "button";
  bExport.addEventListener("click", () => $("btnExport").click());
  const acts = make("div", "m-acts");
  acts.append(bUndo, bRedo, bMore, bExport);
  topbar.prepend(back, nameEl);
  topbar.insertBefore(acts, topbar.querySelector(".topbar-right"));

  /* ── The sheet's head: grip, title, previous / next keyframe, done ── */
  const head = make("div", "m-head"), grip = make("div", "m-grip"), titleEl = make("b", "m-title"), chips = make("div", "m-chips");
  const keyNav = make("span", "m-keys");
  const bScopes = button("m-btn m-scopes-btn", "scopes", "Scopes", () => { app.classList.toggle("m-scopes"); bScopes.classList.toggle("on", app.classList.contains("m-scopes")); scopes.last = 0; });
  const bFine = make("button", "m-fine", "Fine");
  bFine.type = "button"; bFine.title = "Wheels move five times slower"; bFine.setAttribute("aria-pressed", "false");
  bFine.addEventListener("click", () => { runtime.fineWheels = !runtime.fineWheels; bFine.classList.toggle("on", runtime.fineWheels); bFine.setAttribute("aria-pressed", runtime.fineWheels); });
  keyNav.append(bFine, bScopes, button("m-btn", "prevKey", "Previous keyframe", () => goToKeyframe(-1)), button("m-btn", "nextKey", "Next keyframe", () => goToKeyframe(1)));
  const row = make("div", "m-head-row");
  row.append(titleEl, keyNav, button("m-btn m-done", "down", "Close", () => closeSheet()));
  head.append(grip, row, chips);
  const list = make("div", "m-list");
  const tools = make("nav", "m-tools");
  tools.setAttribute("aria-label", "Tools");
  const rail = make("nav", "m-rail");
  rail.setAttribute("aria-label", "Panels");
  app.append(list, head, tools, rail);

  /* ── Sheets ──
     One at a time, named on #app as data-sheet; compact.css shows the panel
     that goes with the name. `panel` sheets are the desktop panels; `list`
     sheets are rows made here (menus a toolbar holds on desktop). */
  const SHEETS = {
    media: { title: "Media", open: () => { if (colorState.ws === "color") setWorkspace("edit"); } },
    inspector: { title: "Edit", open: () => setSideTab("inspector"), keys: true, chips: true },
    mixer: { title: "Mixer", open: () => setSideTab("mixer") },
    // a phone's Color sheet is the Color workspace: live scopes, and a layer's mask on the picture
    color: { title: "Color", open: () => { if (phone()) setWorkspace("color"); setSideTab("color"); }, keys: true },
    transcript: { title: "Transcript and captions", open: () => setSideTab("transcript") },
    canvas: { title: "Canvas" },
    tools: { title: "All timeline tools" },
    more: { title: "More", list: moreRows },
    range: { title: "Range (IN and OUT)", list: rangeRows },
    markers: { title: "Markers", list: markerRows },
    view: { title: "Timeline view", list: viewRows },
    play: { title: "Playback", list: playRows },
    track: { title: "Track", list: trackRows },
    trim: { title: "Trim mode", list: trimRows },
  };
  let sheet = null;
  const defaultSheetH = () => {
    // exactly what it replaces (tracks and tool bar), so the preview does not move when a sheet opens
    const top = els.ruler.getBoundingClientRect().bottom, h = window.innerHeight;
    return Math.round(Math.max(h - top, h * 0.36));
  };
  function openSheet(name, opts = {}) {
    const def = SHEETS[name];
    if (!def) return;
    if (!sheet && phone() && !L.landscape) app.style.setProperty("--m-sheet-h", defaultSheetH() + "px");
    if (phone() && name !== "color" && colorState.ws === "color") setWorkspace("edit");
    const at = sheet === name ? list.scrollTop : 0;   // a row that stays open redraws the list where it was
    sheet = name;
    app.dataset.sheet = name;
    titleEl.textContent = opts.title || def.title;
    keyNav.hidden = !def.keys;
    if (def.open) def.open();
    list.innerHTML = "";
    app.classList.toggle("m-has-list", !!def.list);
    if (def.list) for (const r of def.list()) list.append(r);
    list.scrollTop = at;
    fillChips();
    if (opts.section) showSection(opts.section);
    refresh();
  }
  function closeSheet() {
    if (!sheet) return;
    if (head.contains(document.activeElement) || isTypingTarget(document.activeElement)) document.activeElement.blur();
    sheet = null;
    if (phone() && colorState.ws === "color") setWorkspace("edit");
    app.classList.remove("m-has-list");
    delete app.dataset.sheet;
    state.dirtyTimeline = true;
    refresh();
  }
  const toggleSheet = (n, o) => (sheet === n ? closeSheet() : openSheet(n, o));

  /* Inspector: its sections as chips, so a long list is one tap away */
  const sections = () => [...document.querySelectorAll("#inspector .insp-section")].filter((s) => s.querySelector("h3"));
  const secName = (s) => s.querySelector("h3").textContent.replace(/\s+/g, " ").trim();
  function fillChips() {
    const on = sheet && SHEETS[sheet].chips && compact();
    chips.innerHTML = "";
    head.classList.toggle("has-chips", !!on);
    if (!on) return;
    for (const s of sections()) {
      const b = make("button", "m-chip");
      b.type = "button"; b.textContent = secName(s).replace(/ — .*/, "");
      b.addEventListener("click", () => showSection(secName(s)));
      chips.append(b);
    }
    markChip();
  }
  // the section whose chip was tapped: it stays lit while it is on screen, also when it is near the end of the
  // list and can't be scrolled to the top (the chip would otherwise light the section above it), until the
  // finger or wheel moves the list itself. Kept by name: the Inspector redraws its sections on every edit.
  let picked = null;
  let handAt = -1e9;   // when a finger or the wheel last moved on the list (see the scroll listener below)
  function showSection(want) {
    const s = sections().find((x) => (want instanceof RegExp ? want.test(secName(x)) : secName(x) === want));
    if (!s) return;
    picked = secName(s);
    handAt = -1e9;   // the scroll this makes is the chip's, not the hand's
    els.inspector.scrollTop += s.getBoundingClientRect().top - els.inspector.getBoundingClientRect().top - 8;
    markChip();
  }
  function markChip() {
    const box = els.inspector.getBoundingClientRect(), top = box.top + 24;
    const all = sections();
    let cur = all.filter((s) => s.getBoundingClientRect().top <= top).pop() || all[0];
    const p = picked && all.find((s) => secName(s) === picked);
    if (p) {
      const r = p.getBoundingClientRect();
      if (r.top < box.bottom - 24 && r.bottom > box.top + 24) cur = p; else picked = null;
    } else picked = null;
    [...chips.children].forEach((c, i) => {
      const on = all[i] === cur;
      if (on && !c.classList.contains("on")) chips.scrollTo({ left: c.offsetLeft - 60, behavior: "smooth" });
      c.classList.toggle("on", on);
    });
  }
  // the tapped chip lets go only when the list itself moves under a finger or the wheel: a slider dragged
  // sideways or a wheel turned at the end of the list moves nothing, so it stays
  for (const t of ["touchmove", "wheel"]) els.inspector.addEventListener(t, () => { handAt = performance.now(); }, { passive: true });
  els.inspector.addEventListener("scroll", () => {
    if (performance.now() - handAt < 250) picked = null;
    if (sheet === "inspector") markChip();
  }, { passive: true });

  /* Drag the grip: taller, shorter, or away */
  head.addEventListener("pointerdown", (e) => {
    if (!phone() || L.landscape || e.target.closest("button, .m-chips")) return;
    e.preventDefault();
    const y0 = e.clientY, h0 = head.getBoundingClientRect().top, H = window.innerHeight;
    let h = H - h0;
    const move = (ev) => {
      h = Math.max(90, Math.min(H - 190, H - (h0 + ev.clientY - y0)));   // always leaves the preview in view
      app.style.setProperty("--m-sheet-h", Math.round(h) + "px");
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (h < H * 0.24) closeSheet();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });

  /* ── Rows of the list sheets ── */
  const item = (icon, label, run, o = {}) => {
    const b = button("m-item" + (o.on ? " on" : ""), icon, label, () => { run(); if (o.stay) openSheet(sheet); else closeSheet(); }, escapeHtml(label) + (o.hint ? `<small>${escapeHtml(o.hint)}</small>` : ""));
    b.disabled = !!o.off;
    return b;
  };
  function moreRows() {
    // whatever the desktop top bar holds (and whatever Studio adds to it), by name
    const out = [item("list", "Search everything", () => $("btnSearch").click())];
    for (const b of topbar.querySelectorAll(".topbar-right button, .topbar > button")) {
      if (b.matches(".m-btn, #btnExport, #btnSearch, #btnProjectsDash") || b.closest(".hidden") || b.classList.contains("hidden")) continue;
      const size = b.dataset.trackSize && { s: "Small", m: "Medium", l: "Large" }[b.dataset.trackSize];
      const label = b.id === "btnHelp" ? "Gestures and shortcuts" : size ? `Track height: ${size}` : b.dataset.ws ? `${b.textContent.trim()} workspace` : cmdkName(b);
      const icon = b.id === "btnSettings" ? "adjust" : b.id === "btnHelp" ? "words" : b.dataset.ws ? "color" : size ? "view" : b.id === "btnLayoutReset" ? "all" : "clip";
      if (label && !b.dataset.ws) out.push(item(icon, label, () => b.click(), { on: b.classList.contains("on") && !!size }));
    }
    return out;
  }
  function rangeRows() {
    const has = project.inPoint != null || project.outPoint != null, both = project.inPoint != null && project.outPoint != null;
    return [
      item("trimIn", "Mark IN at the playhead", markIn, { stay: true, hint: project.inPoint != null ? fmt(project.inPoint) : "" }),
      item("trimOut", "Mark OUT at the playhead", markOut, { stay: true, hint: project.outPoint != null ? fmt(project.outPoint) : "" }),
      item("close", "Clear IN and OUT", () => { clearMarkIn(); clearMarkOut(); }, { stay: true, off: !has }),
      item("range", "Play only this range", () => $("btnWorkAreaPlay").click(), { stay: true, on: state.workAreaPlay, off: !both }),
      item("split", "Split clips at IN and OUT", splitAtWorkArea, { off: !has }),
      item("trash", "Lift: remove it, leave the gap", () => liftExtract(false), { off: !both }),
      item("ripple", "Extract: remove it, close the gap", () => liftExtract(true), { off: !both }),
      item("clip", "Keep only this range", trimToWorkArea, { off: !has }),
      item("view", "Zoom to it", zoomToWorkArea, { off: !both }),
    ];
  }
  function markerRows() {
    return [
      item("marker", "Add or remove at the playhead", toggleMarker, { stay: true }),
      item("prevKey", "Previous marker", () => goToMarker(-1), { stay: true }),
      item("nextKey", "Next marker", () => goToMarker(1), { stay: true }),
      ...(project.markers || []).map((m) => item("marker", m.label || "Marker", () => seekToMarker(m), { stay: true, hint: fmt(m.t) })),
    ];
  }
  function viewRows() {
    return [
      item("view", "Fit the whole timeline", zoomToFit), item("clip", "Zoom to the selected clip", zoomToSelection, { off: !state.selIds.size }),
      item("snap", "Snapping", () => $("btnSnap").click(), { stay: true, on: state.snap }),
      item("marker", "What clips snap to…", () => setTimeout(() => openSnapMenu(tools), 0)),
      item("list", "Show empty tracks", () => { runtime.keepEmptyTracks = !runtime.keepEmptyTracks; state.dirtyTimeline = true; }, { stay: true, on: !!runtime.keepEmptyTracks }),
      item("plus", "Add a video track", () => addTimelineTrack("video")), item("plus", "Add an audio track", () => addTimelineTrack("audio")),
      item("range", "Close the gap at the playhead", closeGapAtPlayhead), item("range", "Find the next gap", goToNextGap, { stay: true }),
    ];
  }
  function playRows() {
    return [
      item("trimIn", "Go to the start", gotoTransportHome), item("trimOut", "Go to the end", gotoTransportEnd),
      item("prevKey", "Previous cut", () => goToEditPoint(-1), { stay: true }), item("nextKey", "Next cut", () => goToEditPoint(1), { stay: true }),
      item("back", "Back 1 second", () => setTime(state.time - 1), { stay: true }), item("clip", "Forward 1 second", () => setTime(state.time + 1), { stay: true }),
      item("speed", "Preview speed", () => cyclePreviewRate(1), { stay: true, hint: state.previewRate + "×" }),
      item("undo", "Play backwards", () => shuttle(-1)), item("speed", "Slow play, ¼ speed", () => { setPreviewRate(INCH_RATE); transportStart(); }), ...(phone() ? [item("mixer", "Sound meter beside the picture", () => showMeter(!app.classList.contains("m-meter")), { stay: true, on: app.classList.contains("m-meter") })] : []),   // (a tablet has the Mixer's)
      item("audio", "Audio hold", () => $("btnAudioHold").click(), { stay: true, on: state.audioHold }),
    ];
  }

  /* the picture has no room to spare on a phone, so the meter is there when asked for */
  const METER_KEY = "fablecut-phone-meter";
  function showMeter(on) {
    app.classList.toggle("m-meter", on);
    try { if (on) localStorage.setItem(METER_KEY, "1"); else localStorage.removeItem(METER_KEY); } catch { }
    if (on) requestAnimationFrame(fitVuMeter);
  }
  try { if (localStorage.getItem(METER_KEY)) app.classList.add("m-meter"); } catch { }

  /* one track: what its four header buttons and right-click do on desktop, as rows */
  let trackId = null;
  function trackRows() {
    const id = trackId, on = isTrackEnabled(id), target = isTrackTargeted(id), locked = isTrackLocked(id), solo = state.soloId === id, rm = canRemoveTrack(id);
    const audio = id[0] === "A";
    return [
      item("check", "Edits reach this track", () => toggleTrackTargeted(id), { stay: true, on: target, hint: target ? "on" : "off" }),
      item(audio ? "volume" : "source", audio ? "Sound" : "Picture", () => toggleTrackEnabled(id), { stay: true, on, hint: on ? "on" : "off" }),
      item("select", "Solo: only this track", () => toggleTrackSolo(id), { stay: true, on: solo, hint: solo ? "on" : "off" }),
      item("mask", "Locked: nothing on it changes", () => toggleTrackLocked(id), { stay: true, on: locked, hint: locked ? "on" : "off" }),
      item("plus", "Add a video track", () => addTimelineTrack("video")), item("plus", "Add an audio track", () => addTimelineTrack("audio")),
      item("trash", "Remove this track", () => removeTimelineTrack(id), { off: !rm.ok, hint: rm.ok ? "" : rm.reason }),
    ];
  }
  // (capture: on a phone the letter opens the sheet instead of switching the target)
  els.trackHeaders.addEventListener("click", (e) => {
    const h = e.target.closest(".track-head");
    if (!compact() || !h) return;
    if (!phone() && e.pointerType === "mouse" && e.target.closest("button")) return;   // a tablet with a mouse keeps the small buttons
    e.preventDefault(); e.stopPropagation();
    trackId = h.dataset.track;
    if (phone()) { openSheet("track", { title: "Track " + trackId }); return; }
    const on = isTrackEnabled(trackId), id = trackId, rm = canRemoveTrack(id), r = h.getBoundingClientRect();
    popMenu(r.right, r.top, [[isTrackTargeted(id) ? "Edits skip this track" : "Edits reach this track", () => toggleTrackTargeted(id)],
      [(on ? "Turn off its " : "Turn on its ") + (id[0] === "A" ? "sound" : "picture"), () => toggleTrackEnabled(id)], [state.soloId === id ? "End solo" : "Solo: only this track", () => toggleTrackSolo(id)],
      [isTrackLocked(id) ? "Unlock" : "Lock: nothing on it changes", () => toggleTrackLocked(id)], ["Add a video track", () => addTimelineTrack("video")], ["Add an audio track", () => addTimelineTrack("audio")],
      ["Remove this track", () => removeTimelineTrack(id), !rm.ok]]);
  }, true);
  const TRIM_HELP = {
    select: "Grips trim this clip; the rest stays put", ripple: "Grips trim; everything after it follows", roll: "Grips move the cut between two clips",
    slip: "Drag the selected clip: another part of its source", slide: "Drag the selected clip: its neighbours make room",
  };
  function trimRows() {
    return Object.keys(EDIT_TOOLS).map((k) => item({ select: "select", ripple: "ripple", roll: "split", slip: "range", slide: "clip" }[k], EDIT_TOOLS[k].label, () => setEditTool(k), { on: state.tool === k, hint: TRIM_HELP[k] }));
  }
  function selectMode(on) {
    runtime.selectMode = !!on;
    app.classList.toggle("m-selecting", !!on);
    if (!on && state.selIds.size > 1) selectClip(null);
    shown = "";
    refresh();
  }

  /* ── Tool bar: what it offers follows the selection ── */
  const insp = (label, icon, section) => ({ label, icon, run: () => openSheet("inspector", { section }) });
  const T = {
    media: { label: "Media", icon: "media", run: () => { openSheet("media"); setBinTab("project"); } },
    audio: { label: "Audio", icon: "audio", run: () => { openSheet("media", { title: "Audio" }); setBinTab("music"); } },
    text: { label: "Text", icon: "text", run: () => { addTitle(); openSheet("inspector", { section: /^Text$/ }); } },
    graphics: { label: "Graphics", icon: "shapes", run: () => { openSheet("media", { title: "Graphics" }); setBinTab("elements"); } },
    captions: { label: "Captions", icon: "words", run: () => openSheet("transcript") },
    adjust: { label: "Adjust", icon: "adjust", run: () => { addAdjust(); openSheet("inspector", { section: /^Filter/ }); } },
    mixer: { label: "Mixer", icon: "mixer", run: () => openSheet("mixer") },
    markers: { label: "Markers", icon: "marker", run: () => openSheet("markers") },
    range: { label: "Range", icon: "range", run: () => openSheet("range") },
    canvas: { label: "Canvas", icon: "canvas", run: () => openSheet("canvas") },
    sequences: { label: "Sequences", icon: "list", run: () => $("btnSequences").click() },
    view: { label: "View", icon: "view", run: () => openSheet("view") },
    select: { label: "Select", icon: "select", run: () => selectMode(true) },
    selAll: { label: "All", icon: "all", run: () => setSelection(project.clips.map((c) => c.id)) },
    selNone: { label: "None", icon: "close", run: () => setSelection([]) },
    trim: { label: "Trim mode", icon: "ripple", run: () => openSheet("trim") },
    all: { label: "All tools", icon: "all", run: () => openSheet("tools") },
    split: { label: "Split", icon: "split", run: () => splitAtPlayhead() },
    del: { label: "Delete", icon: "trash", run: () => $("btnDelete").click() },
    ripple: { label: "Ripple del.", icon: "ripple", run: () => $("btnRippleDelete").click() },
    trimIn: { label: "Trim start", icon: "trimIn", run: () => trimToPlayhead("in") },
    trimOut: { label: "Trim end", icon: "trimOut", run: () => trimToPlayhead("out") },
    color: { label: "Color", icon: "color", run: () => openSheet("color") },
    trans: { label: "Transition", icon: "trans", run: () => { addTransitionAtPlayhead(); openSheet("inspector", { section: /^Transition/ }); } },
    edit: { label: "Edit", icon: "edit", run: () => openSheet("inspector") },
    // a volume point at the playhead (there already: takes it away), then drag it on the clip
    volKey: { label: "Vol. point", icon: "animate", run: () => {
      const c = getClip(state.selId);
      if (!c) return;
      if (isGroupLocked(c)) { toastLocked(); return; }
      const snap = undoSnapshot();
      if (!toggleKfAtPlayhead(c, "volume")) { toast("Move the playhead over the clip to add or remove a point"); return; }
      pushUndo(snap);
      mirrorVolume(c);
      state.dirtyTimeline = true; scheduleSave(); renderInspector();
    } },
    volume: insp("Volume", "volume", /^Audio \/ Time/), speed: insp("Speed", "speed", /^Audio \/ Time/),
    filter: insp("Filters", "filter", /^Filter/), animate: insp("Animate", "animate", /^Motion$/), transform: insp("Position", "canvas", /^Transform/),
    crop: insp("Crop", "canvas", /^Layout/), mask: insp("Masks", "mask", /^Masks/), cutout: insp("Cut-out", "cutout", /^Keying/),
    track: insp("Tracking", "track", /^Tracking/), words: { label: "Edit text", icon: "text", run: () => editText() }, style: insp("Style", "style", /^Title/), font: insp("Font", "style", /^Font/),
    shape: insp("Shape", "shapes", /^Shape layer/), duck: insp("Auto-duck", "volume", /^Auto-duck/), fx: insp("Effects", "filter", /^Audio effects/),
    silence: insp("Silence", "words", /^Silence/), beats: insp("Beats", "marker", /^Beats/),
    source: { label: "Source", icon: "source", run: () => { const c = getClip(state.selId); if (c) loadSourceFromClip(c, { timelineTime: state.time }); } },
    openComp: { label: "Open", icon: "source", run: () => { const c = getClip(state.selId); if (c && c.compId) enterComp(c.compId, c); } },
    fields: insp("Fields", "text", /^(Template|Composition)/),
    menu: { label: "More", icon: "more", run: (e) => { const c = getClip(state.selId), r = e.currentTarget.getBoundingClientRect(); if (c) showClipCtxMenu(r.left, r.top, c); } },
  };
  const BARS = {
    none: ["media", "audio", "text", "graphics", "captions", "adjust", "select", "mixer", "canvas", "markers", "range", "view", "sequences", "all"],
    video: ["split", "del", "trimIn", "trimOut", "trim", "speed", "volume", "filter", "color", "transform", "crop", "animate", "trans", "mask", "cutout", "track", "silence", "source", "ripple", "menu", "edit"],
    image: ["split", "del", "filter", "color", "transform", "crop", "animate", "trans", "mask", "cutout", "ripple", "menu", "edit"],
    audio: ["split", "del", "trimIn", "trimOut", "trim", "volume", "volKey", "speed", "fx", "duck", "beats", "silence", "trans", "ripple", "menu", "edit"],
    text: ["words", "style", "font", "split", "del", "transform", "animate", "trans", "mask", "ripple", "menu", "edit"],
    shape: ["shape", "split", "del", "transform", "animate", "trans", "mask", "ripple", "menu", "edit"],
    adjust: ["filter", "color", "split", "del", "trans", "mask", "ripple", "menu", "edit"],
    comp: ["openComp", "fields", "split", "del", "filter", "color", "transform", "animate", "trans", "mask", "ripple", "menu", "edit"],
    multi: ["split", "del", "ripple", "menu", "edit"],
    select: ["selAll", "selNone", "del", "ripple", "split", "menu", "edit"],
    trans: ["del", "trans", "edit"],
  };
  const kindBar = (c) => BARS[c.kind] ? c.kind : (c.kind === "svg" || c.kind === "rive") ? "image" : "multi";
  function context() {
    if (runtime.selectMode) return "select";
    const c = getClip(state.selId);
    if (!c) return "none";
    if (state.transFocus) return "trans";
    return state.selIds.size > 1 && selectedClips().some((x) => !withLinked([c]).includes(x)) ? "multi" : kindBar(c);
  }
  let shown = "";
  function renderTools() {
    const ctx = context();
    if (ctx === shown) return;
    shown = ctx;
    tools.innerHTML = "";
    tools.dataset.ctx = ctx;
    if (ctx === "select") tools.append(button("m-tool m-desel", "check", "Done selecting", () => selectMode(false), "Done"));
    else if (ctx !== "none") tools.append(button("m-tool m-desel", "down", "Deselect", () => selectClip(null)));
    for (const k of BARS[ctx]) {
      const t = T[k], b = button("m-tool", t.icon, t.label, t.run, t.label);
      b.dataset.tool = k;
      tools.append(b);
    }
    tools.scrollTo(0, 0);
  }

  /* ── Source monitor on a phone: what its desktop head and transport hold, as one row under the picture ── */
  const src = make("div", "m-src");
  src.append(
    button("btn m-src-btn", "down", "Back to the timeline", () => setMonitorMode("program"), "Timeline"),
    button("btn m-src-btn", "trimIn", "Mark IN", () => markIn(), "IN"), button("btn m-src-btn", "trimOut", "Mark OUT", () => markOut(), "OUT"),
    button("btn m-src-btn", "plus", "Insert at the playhead", () => insertSourceAtPlayhead(), "Insert"),
    button("btn m-src-btn", "clip", "Replace at the playhead", () => replaceSourceAtPlayhead(), "Replace"));
  els.sourceScrub.after(src);

  /* ── The keys a monitor tool reads (Enter, Backspace, Esc, Shift, Alt, Ctrl) as buttons. They stand in the
       transport's place while such a tool is in use, so the picture doesn't move ── */
  const mods = { shift: false, alt: false, ctrl: false };
  const prec = make("div", "m-prec");
  els.btnPlay.closest(".transport").append(prec);
  const key = (k) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  const keyBtn = (icon, label, k) => { const b = button("m-prec-btn", icon, label, () => { key(k); refresh(); }, label); return b; };
  const modBtn = (label, m, hint) => { const b = make("button", "m-prec-btn m-mod" + (mods[m] ? " on" : ""), label); b.type = "button"; b.title = hint; b.setAttribute("aria-pressed", mods[m]); b.addEventListener("click", () => { mods[m] = !mods[m]; precSig = ""; refresh(); }); return b; };
  let precSig = "";
  function toolInUse() {
    const c = getClip(state.selId);
    if (trackUi.run) return "run";
    if (isSourceMode() || state.playing) return "";
    if ((maskUi.tool === "pen" && c && maskUi.clip === c.id) || (shapeUi.tool === "pen" && c && shapeUi.clip === c.id)) return "pen";
    if ((maskUi.tool === "draw" && c && maskUi.clip === c.id) || drawingLayerMask(c)) return "draw";
    if (colorState.pick || colorState.curvePick || colorState.qualPick || trackUi.tool === "point") return "pick";
    if (runtime.anchorTool) return "anchor";
    if (maskEditActive(c) || maskEditing(c) || shapeEditActive(c)) return "edit";
    if (motionPathActive(c) && pathUi.clip === c.id && pathUi.key >= 0) return "path";
    return "";
  }
  function renderPrec() {
    const use = toolInUse(), sig = use + JSON.stringify(mods);
    if (sig === precSig) return;
    precSig = sig;
    app.classList.toggle("m-tooling", !!use);
    prec.innerHTML = "";
    if (!use) { mods.shift = mods.alt = mods.ctrl = false; return; }
    if (use === "pen") prec.append(keyBtn("undo", "Undo point", "Backspace"), keyBtn("close", "Cancel", "Escape"), keyBtn("check", "Done", "Enter"));
    else if (use === "draw" || use === "pick") prec.append(make("span", "m-prec-say", use === "draw" ? "Draw around it with a finger" : "Tap the picture"), keyBtn("close", "Cancel", "Escape"));
    else if (use === "run") prec.append(make("span", "m-prec-say", "Tracking…"), keyBtn("close", "Stop", "Escape"));
    else if (use === "path") {
      const done = button("m-prec-btn", "check", "Done", () => { pathUi.key = -1; state.dirtyTimeline = true; precSig = ""; refresh(); }, "Done");
      prec.append(modBtn("Pull handles", "alt", "Drag the point to pull curve handles out of it, or one handle alone"), make("span", "m-prec-say", "Two taps: a corner"), done);
    }
    else if (use === "anchor") prec.append(modBtn("Snap", "shift", "Snaps to the picture's centre"), keyBtn("check", "Done", "Escape"));
    else prec.append(modBtn("Snap", "shift", "Turns in 15° steps, keeps proportions"), modBtn("Break handles", "alt", "Moves one handle of a pair, or pulls new ones from a point"), modBtn("Add point", "ctrl", "The next tap on the outline adds a point"), keyBtn("check", "Done", "Escape"));
  }

  /* ── The Project tab's right-click menu (new folder, new composition, proxies) has a button too ── */
  const binMore = button("btn tiny m-bin-more", "more", "New folder, new composition", (e) => { const r = e.currentTarget.getBoundingClientRect(); openProjectTabMenu(r.left, r.bottom); });
  els.binTools.append(binMore);

  /* a file's or folder's menu on a finger: the row's last button opens it, so nothing is removed by a near miss */
  const popMenu = (x, y, rows) => {
    const menu = make("div", "ctx-menu");
    for (const [label, run, off] of rows) {
      const b = make("button", "ctx-item", `<span>${escapeHtml(label)}</span>`);
      b.type = "button"; b.disabled = !!off;
      b.addEventListener("click", () => { hideTrackCtxMenu(); run(); });
      menu.append(b);
    }
    showPopover(menu, x, y);
  };
  /** Pick a folder by name (`bar` and what is in it are left out); null is the top level. */
  function moveToFolder(x, y, now, run, bar = null) {
    const rows = [], walk = (parent, depth) => {
      for (const f of folderChildren(parent)) {
        if (f.id === bar) continue;
        rows.push(["\u2003".repeat(depth) + f.name, () => run(f.id), f.id === now]);
        walk(f.id, depth + 1);
      }
    };
    walk(null, 0);
    popMenu(x, y, [["No folder", () => run(null), now == null], ...rows]);
  }
  function folderMenu(x, y, id) {
    const f = getFolder(id);
    if (!f) return;
    popMenu(x, y, [["Rename", () => startFolderRename(id)], ["New subfolder", () => addFolder(id)],
      ["Move to folder…", () => moveToFolder(x, y, f.parentId || null, (p) => moveFolderToParent(id, p), id), project.folders.length < 2],
      ["Delete the folder, keep its media", () => deleteFolder(id)]]);
  }
  els.binList.addEventListener("click", (e) => {
    const x = compact() && e.target.closest(".bin-del"), row = x && x.closest(".bin-item, .bin-folder");
    if (!row) return;
    e.preventDefault(); e.stopPropagation();
    const r = x.getBoundingClientRect(), m = row.dataset.mediaId && getMedia(row.dataset.mediaId);
    if (m) showMediaMenu(r.left, r.bottom, m); else if (row.dataset.folderId) folderMenu(r.left, r.bottom, row.dataset.folderId);
  }, true);

  /* Search presses the desktop tabs; here their panel may be out of sight, so it comes up as its sheet */
  document.addEventListener("click", (e) => {
    const b = compact() && e.target.closest && e.target.closest("#sideTabs [data-side], #binTabs button, #binSubTabs button, #wsSwitch [data-ws]");
    if (!b) return;
    const want = b.dataset.side || (b.dataset.ws === "color" ? "color" : b.dataset.ws ? null : "media");
    if (want && sheet !== want) openSheet(want);
  });

  /* Title styles: a mouse previews one by hovering. Here a tap previews it, "Use it" (or a second tap) takes it */
  document.addEventListener("click", (e) => {
    const opt = compact() && e.target.closest && e.target.closest(".style-opt:not(.media-opt)");
    if (!opt || !runtime.styleMenu || opt.classList.contains("m-try")) return;
    e.preventDefault(); e.stopPropagation();
    const menu = opt.parentNode;
    for (const o of menu.querySelectorAll(".m-try, .m-use")) if (o.classList.contains("m-use")) o.remove(); else o.classList.remove("m-try");
    opt.classList.add("m-try");
    opt.dispatchEvent(new MouseEvent("mouseenter"));
    const use = make("button", "btn primary m-use", `Use ${escapeHtml(opt.textContent)}`);
    use.type = "button";
    use.addEventListener("click", () => opt.click());
    menu.append(use);
  }, true);

  /* ── The editor's hints name the mouse and keys; on a finger they name the touch ──
     (a word inside quotes or with a file ending is a name, and stays) */
  const SAY = [
    [/^Pen: click[^]*$/, "Tap to add points, drag to curve them. Tap the first point to close the shape, or use the buttons under the picture."],
    [/^On the monitor: [^]*$/, "On the picture: drag inside to move it, drag its points, corners and knob. The buttons under the picture do the rest."],
    [/^Drag it on the monitor: [^]*$/, "Drag it on the picture: inside moves, handles resize, the knob rotates. The buttons under the picture do the rest."],
    [/ You can switch tabs; export continues\.$/, " Keep this page open until it's done; a phone may pause it in the background."],
    [/^Draw: drag around/, "Drag around"], [/ — Esc stops/, ""], [/ ?Esc (cancels|deselects|stops)\.?/g, ""], [/press Esc to stop/, "press Stop"], [/Ctrl\+Z puts/, "Undo puts"], [/\(I \/ O\)/, "(IN / OUT)"],
    [/\bin the monitor\b/g, "in the picture"], [/\bon the monitor\b/g, "on the picture"],
    [/\b([Dd])ouble-click\b/g, "$1ouble-tap"], [/\bright-click\b/g, "hold"], [/\bRight-click\b/g, "Hold"], [/\bCtrl-click\b/g, "tap"],
    [/\bClick\b(?!\S*\.\w)/g, "Tap"], [/\bclick\b(?!\S*\.\w)/g, "tap"],
  ];
  const words = (s) => String(s).split(/("[^"]*"|“[^”]*”)/).map((part, i) => (i % 2 ? part : SAY.reduce((t, [a, b]) => t.replace(a, b), part))).join("");
  const NOTES = ".cl-note, .hint, .comp-open-hint, .tr-note, .tr-empty, .bin-pop-hint, .bin-empty p";
  function reword(root) {
    for (const n of root.querySelectorAll(NOTES)) {
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) { const s = words(t.data); if (s !== t.data) t.data = s; }
    }
  }
  if (typeof MutationObserver !== "undefined") {
    const seen = new MutationObserver((list) => { if (compact()) for (const r of new Set(list.map((m) => m.target))) if (r.isConnected) reword(r); });
    for (const r of [els.inspector, els.colorPage, els.transcriptPage, els.tracks, els.binList, document.body]) if (r) seen.observe(r, { childList: true });
  }

  /* ── The shortcuts dialog begins with what fingers do ── */
  const GESTURES = () => [
    ["Timeline", [
      [phone() ? "Drag" : "Drag the ruler", "Move through time; it plays on from there"], ["Pinch", phone() ? "Zoom the timeline around the playhead" : "Zoom the timeline around your fingers"], ["Tap a clip", "Select it: the tools below follow"],
      ["Hold a clip, then move", "Pick it up: another place, another track"], ["Hold a clip, let go", "Its menu"], ["White grips", "Trim the selected clip (Trim mode has ripple, roll, slip and slide)"],
      ["Small squares, yellow line", "Fades and volume of the selected sound"], ["Two taps on a clip", "Open it in Source; a composition opens"], ["Select", "Tap several clips, or drag a box over them"],
      ["Hold a marker", "Move it; let go for its name and colour"], ...(phone() ? [["Tap a track's letter", "Sound or picture on and off, lock, solo, new tracks"]] : []),
    ]],
    ["Picture", [
      ["Tap, then drag", "Select what is there, and move it"], ["Two fingers on it", "Size, turn and move at once"], ["Two fingers beside it", "Zoom the view; one finger then moves it"],
      ["Two taps", "On a title: its text. Elsewhere: the whole picture again"], ["Picking a colour or point", "A magnifier shows the spot; lift to take it"],
      ["Pen, masks, paths", "Their keys (Undo point, Snap, Add point, Done) stand where Play was"],
    ]],
    ["Panels", [
      ["Drag a slider sideways", "Changes it from where it was; up and down scrolls"], ["Tap a number", "Type it"], ["Hold a name", "Reset it, or its keyframes"], ["Two taps on a slider, fader or wheel", "Back to its default, where it has one"],
      ["Hold a file, then move", "Carry it to the timeline or a folder"], ["Hold a word, then drag", "Select words in the transcript; drag the ends to adjust"], ["Color wheels", "Drag the dot; the rest of the wheel scrolls"],
      ["Back", "Closes what is open, one thing at a time"], ...(phone() ? [["Drag a sheet's bar", "Taller, shorter, or away"]] : []),
    ]],
  ];
  function fillHelp() {
    const box = $("helpKeys"), title = $("helpOverlay").querySelector("h2");
    box.querySelectorAll(".m-gestures").forEach((s) => s.remove());
    title.textContent = compact() ? "Gestures and shortcuts" : "Keyboard shortcuts";
    if (!compact()) return;
    const secs = GESTURES().map(([name, rows]) => {
      const s = make("section", "keys-sec m-gestures", `<h3>Touch: ${name}</h3><table class="keys">${rows.map(([a, b]) => `<tr><td>${escapeHtml(a)}</td><td>${escapeHtml(b)}</td></tr>`).join("")}</table>`);
      return s;
    });
    box.prepend(...secs);
  }
  $("btnHelp").addEventListener("click", () => { if (compact() && document.activeElement === $("helpFilter")) $("helpFilter").blur(); });   // its field would bring the keyboard up over the list

  /* ── Importing: which file it is at, and afterwards what couldn't be used and why ── */
  const imp = make("div", "m-import");
  imp.setAttribute("role", "status");
  imp.hidden = true;
  document.body.append(imp);
  window.addEventListener("fablecut:importing", (e) => {
    const { i, n, name, notes } = e.detail;
    if (!compact()) return;
    imp.hidden = i >= n && !notes.length;
    imp.innerHTML = i < n
      ? `<p><b>Adding ${n > 1 ? `${i + 1} of ${n}` : "your file"}</b><span>${escapeHtml(name)}</span></p><div class="m-import-bar"><i style="width:${Math.round((i + .3) / n * 100)}%"></i></div>`
      : `<p><b>${notes.length === 1 ? "One file needs a look" : `${notes.length} files need a look`}</b></p>${notes.slice(0, 8).map((q) => `<p><b>${escapeHtml(q.name)}</b><span>${escapeHtml(q.why)}.</span></p>`).join("")}`;
    if (i >= n && notes.length) { const ok = make("button", "btn primary", "OK"); ok.type = "button"; ok.addEventListener("click", () => { imp.hidden = true; }); imp.append(ok); }
  });

  /* ── While an export runs the screen stays on (a phone that locks stops it) ── */
  let lock = null;
  const exporting = () => !els.exportOverlay.classList.contains("hidden") || state.exporting;
  async function keepAwake() {
    if (!exporting()) { if (lock) { const l = lock; lock = null; l.release().catch(() => { }); } return; }
    if (lock || document.hidden || !navigator.wakeLock) return;
    try {
      const l = await navigator.wakeLock.request("screen");
      if (!exporting()) { l.release().catch(() => { }); return; }
      lock = l;
      l.addEventListener("release", () => { if (lock === l) lock = null; });   // the system takes it back when the page is hidden
    } catch { }
  }
  if (typeof MutationObserver !== "undefined") new MutationObserver(() => { if (compact() || lock) keepAwake(); }).observe(els.exportOverlay, { attributes: true, attributeFilter: ["class"] });
  let leftAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (!compact()) return;
    if (document.hidden) { leftAt = exporting() ? performance.now() : 0; if (runtime.saveTimer && typeof flushSave === "function") flushSave(); return; }   // an edit still waiting is written while there is time
    if (!exporting()) return;
    keepAwake();
    if (leftAt && performance.now() - leftAt > 20000) toast("The export goes on from where it was");
  });

  /* ── A phone's or tablet's Back button (or its edge swipe) ──
     It closes what is open, one thing at a time, and only then leaves. One spare entry in the page's
     history stands under the editor for it; it is put back after each use. */
  let spare = false;
  const guard = () => { if (spare || !compact() || document.querySelector(".fcs-gate")) return; spare = true; history.pushState({ fablecut: 1 }, ""); };
  window.addEventListener("click", (e) => { if (e.isTrusted) guard(); }, true);   // browsers count only entries made by a person's touch
  const esc = () => { const t = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body; t.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); };
  const seen = (sel) => [...document.querySelectorAll(sel)].filter((el) => !el.hidden && !el.classList.contains("hidden") && el.getClientRects().length).pop();
  function stepBack() {
    if (!imp.hidden) { imp.hidden = true; return true; }
    const panel = seen(".fcs-agent-pop, .fcs-ver, .fcs-rep, .fcs-me-pop, .fcs-folder-pop, .fcs-ask, .fcs-up-shade, .fcs-ready");
    if (panel) { esc(); if (seen("." + [...panel.classList].join("."))) { const x = panel.querySelector(".x, [data-act*=close], [data-up*=close]"); if (x) x.click(); else panel.hidden = true; } return true; }
    if (seen(".ctx-menu, .fc-select-list")) { hideTrackCtxMenu(); esc(); return true; }
    if (runtime.styleMenu) { closeStylePicker(); return true; }
    if (!els.exportOverlay.classList.contains("hidden")) { toast("The export is running. Cancel stops it"); return true; }
    const dlg = seen(".overlay");
    if (dlg) {
      esc();
      if (!dlg.classList.contains("hidden")) { const b = [...dlg.querySelectorAll("button")].find((q) => /^(close|cancel|✕)$/i.test((q.textContent || "").trim()) || /close/i.test(q.id)); if (b) b.click(); else dlg.classList.add("hidden"); }
      return true;
    }
    if (toolInUse()) { esc(); if (toolInUse() === "path") pathUi.key = -1; precSig = ""; refresh(); return true; }
    if (sheet && (phone() || !RAIL.some(([n]) => n === sheet))) { closeSheet(); return true; }   // a tablet's side panel is part of the layout; its lists are not
    if (isSourceMode()) { setMonitorMode("program"); return true; }
    if (runtime.selectMode) { selectMode(false); return true; }
    if (state.compCtx) { exitComp(1); refresh(); return true; }
    if (state.selId) { selectClip(null); return true; }
    return false;
  }
  let askedAt = -Infinity;
  window.addEventListener("popstate", () => {
    if (!spare) return;
    spare = false;
    if (!compact() || document.querySelector(".fcs-gate")) return;
    if (stepBack()) { guard(); return; }
    const home = window.__fcStudio && leave();
    if (home) { home.click(); return; }                       // Studio: to its Projects page
    if (performance.now() - askedAt < 3500) { history.back(); return; }
    askedAt = performance.now();
    toast("Back again to leave the editor");
    guard();
  });

  /* ── Tablet: the rail that picks the one side panel ── */
  const RAIL = [["media", "Media", "media"], ["inspector", "Edit", "edit"], ["color", "Color", "color"], ["mixer", "Mixer", "mixer"], ["transcript", "Words", "words"]];
  for (const [name, label, icon] of RAIL) {
    const b = button("m-tool", icon, label, () => toggleSheet(name), label);
    b.dataset.panel = name;
    rail.append(b);
  }

  /* Phone, upright: the preview gets the height its picture needs at full width, the timeline the rest */
  function fitPreview() {
    if (!phone() || L.landscape) return;
    const W = window.innerWidth, H = window.innerHeight;
    const pic = W * (project.height || 9) / (project.width || 16) + 16;
    const prev = splitAt ? H * splitAt : Math.max(H * 0.3, Math.min(H * 0.46, pic));
    app.style.setProperty("--m-tl", Math.round(Math.max(150, H - 48 - 50 - 62 - prev)) + "px");
  }
  /* …unless the bar between them was dragged: that share of the screen is kept. Two taps hand it back. */
  const SPLIT_KEY = "fablecut-phone-split";
  let splitAt = 0;
  try { splitAt = clamp(+localStorage.getItem(SPLIT_KEY) || 0, 0, 0.6); } catch { }
  const keepSplit = (v) => { splitAt = v; try { if (v) localStorage.setItem(SPLIT_KEY, v.toFixed(3)); else localStorage.removeItem(SPLIT_KEY); } catch { } fitPreview(); };
  const split = make("div", "m-split");
  split.title = "Drag to resize the preview";
  els.timelineScroll.closest(".timeline-panel").before(split);
  split.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const y0 = e.clientY, H = window.innerHeight, h0 = els.monitorStage.getBoundingClientRect().height;
    split.setPointerCapture(e.pointerId);
    const move = (ev) => { splitAt = clamp((h0 + ev.clientY - y0) / H, 0.18, 0.6); fitPreview(); state.dirtyTimeline = true; };
    const up = () => { split.removeEventListener("pointermove", move); split.removeEventListener("pointerup", up); split.removeEventListener("pointercancel", up); if (splitAt) keepSplit(splitAt); };
    split.addEventListener("pointermove", move); split.addEventListener("pointerup", up); split.addEventListener("pointercancel", up);
  });
  split.addEventListener("dblclick", () => keepSplit(0));

  /* Nothing on the timeline yet: one big way in. What is picked goes to the bin and, one after the other, onto V1 */
  const start = make("div", "m-start");
  start.append(button("btn primary m-add", "plus", "Add clips", () => { addToTimeline = true; els.fileInput.click(); }, "Add clips"));
  start.append(make("p", "dim", "Videos, photos or music from this device"));
  els.timelineScroll.closest(".timeline").append(start);
  let addToTimeline = false;
  els.fileInput.addEventListener("cancel", () => { addToTimeline = false; });
  window.addEventListener("fablecut:imported", async (e) => {
    if (!addToTimeline) return;
    addToTimeline = false;
    // what is inside each file (sound or none) is read just after the import: a moment for it
    const gen = e.detail.gen;   // the project they were imported into
    for (let i = 0; i < 40 && state.connected && e.detail.media.some((m) => !m.transient && m.size == null); i++) await new Promise((r) => setTimeout(r, 100));
    if (gen !== runtime.projectGen) return;
    // an empty project takes the first picture's shape (a phone clip is upright), at most 1080 on its short side
    const pic = e.detail.media.find((m) => m.width && m.height);
    if (pic && !project.clips.length) {
      const k = Math.min(1, 1080 / Math.min(pic.width, pic.height)), even = (v) => Math.max(2, Math.round(v * k / 2) * 2);
      setCanvasSize(even(pic.width), even(pic.height));
    }
    let at = 0, placed = 0;
    const snap = undoSnapshot(), steps = runtime.undo.slice();
    for (const m of e.detail.media) {
      const c = m.kind === "audio" ? addClipFromMedia(m, null, 0) : addClipFromMedia(m, "V1", at);
      if (c) placed++;
      if (c && m.kind !== "audio") at = c.start + c.duration;
    }
    if (placed) { runtime.undo.splice(0, runtime.undo.length, ...steps); pushUndo(snap); }   // one import, one undo
    selectClip(null); setTime(0);
    closeSheet();
  });
  /* the clips start half a view in: a narrower or wider timeline has to be laid out again */
  if (typeof ResizeObserver !== "undefined") {
    let w = 0;
    new ResizeObserver(() => {
      const now = els.timelineScroll.clientWidth;
      if (now === w || !compact()) return;
      w = now; state.dirtyTimeline = true; noteActivity();
    }).observe(els.timelineScroll);
  }

  /* two taps on a title: its text, ready to type */
  function editText() {
    openSheet("inspector", { section: /^Text$/ });
    const t = els.inspector.querySelector("textarea");
    if (t) { t.focus(); t.select(); }
  }

  let queued = false;
  function refresh() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!compact()) return;
      const inComp = !!state.compCtx;
      nameEl.textContent = inComp ? "In " + project.name.split(" › ").pop() : project.name;
      back.hidden = !inComp && !leave();
      back.setAttribute("aria-label", inComp ? "Back to the timeline around it" : "Projects");
      start.hidden = project.clips.length > 0;
      fitPreview();
      bUndo.disabled = !runtime.undo.length; bRedo.disabled = !runtime.redo.length;
      renderTools();
      renderPrec();
      if (sheet === "inspector" && chips.children.length !== sections().length) fillChips();
      for (const b of rail.children) b.classList.toggle("on", b.dataset.panel === sheet);
    });
  }
  window.addEventListener("fablecut:selection", refresh);
  for (const ev of ["pointerup", "click", "keyup", "change"]) window.addEventListener(ev, refresh);   // an edit may have ended (a button acts on click): undo / redo and the tool's keys follow

  /* ── Layout changes: an open sheet stays open where the new layout has one ── */
  function onLayout() {
    fillHelp();
    if (compact()) {
      reword(els.binList);
      if (sheet && !(sheet in SHEETS)) closeSheet();
      if (L.mode === "tablet" && !sheet) openSheet("media");
      if (sheet && SHEETS[sheet].list) {   // its rows depend on the layout; the one with the focus keeps it
        const on = list.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") : "";
        openSheet(sheet, { title: titleEl.textContent });
        const row = on && [...list.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === on);
        if (row) row.focus({ preventScroll: true });
      }
      if (phone() && sheet && !L.landscape) app.style.setProperty("--m-sheet-h", Math.round(window.innerHeight * 0.5) + "px");
      shown = "";
      refresh();
    } else delete app.dataset.sheet;
    if (compact() && sheet) app.dataset.sheet = sheet;
  }
  window.addEventListener("fablecut:layout", onLayout);
  onLayout();

  /* the transport's own ⋯ (phone): everything that does not fit the row */
  $("btnSpeed").after(button("btn icon m-play-more", "more", "More playback controls", () => toggleSheet("play")));

  self.FableCutCompact = { modal: [".ctx-menu", ".style-menu", ".fc-select-list"], mods, words, stepBack, moveToFolder, folderMenu, usedAddPoint: () => { if (mods.ctrl) { mods.ctrl = false; precSig = ""; refresh(); } }, selectMode, editText, openSheet, closeSheet, toggleSheet, refresh, get sheet() { return sheet; } };
})();
