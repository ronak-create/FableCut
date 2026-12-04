/* Two changes to one project at the same time, both kept.

   An agent or another tab writes the project while this tab holds an edit it
   hasn't saved yet. merge(base, mine, theirs) compares both with the document
   they started from and returns one that has both changes:

   - what only one side changed is taken from that side, down to a single
     property of a clip, a track, a marker, a composition or a sequence;
   - what both changed is taken from `mine`, the person's own edit;
   - lists of things with an id are matched by id, so a clip added, removed or
     moved on one side stays added, removed or moved. What one side removed and
     the other changed follows `mine` as well. Markers are matched by their time.
   - a clip's place in time (track, start, duration, in) is one value: half of
     one move and half of another would be a third move nobody made.

   The three documents are never changed. Returns { doc, clashes }: clashes
   counts the places both had changed differently. Loaded by the editor as a
   plain script (global `FableCutMerge`) and required by the tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./sequences.js"));
  else root.FableCutMerge = factory(root.FableCutSeq);
})(typeof self !== "undefined" ? self : this, function (Seq) {
  "use strict";

  const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const TIMING = ["track", "start", "duration", "in"];

  /** Equal as saved: key order doesn't count, a key set to undefined is no key. */
  function same(a, b) {
    if (a === b) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
    if (!isObj(a) || !isObj(b)) return a !== a && b !== b;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => has(b, k) && same(a[k], b[k]));
  }
  /** A list whose entries can be told apart, as a Map: things by their id, markers (which have none) by their time,
   *  names (tags, locked tracks) by themselves. Null for any other list: it is one value. */
  function keyed(list, key) {
    if (!Array.isArray(list)) return null;
    const m = new Map();
    for (const x of list) {
      const k = typeof x === "string" ? x : !isObj(x) ? null : typeof x.id === "string" ? x.id : key === "markers" && typeof x.t === "number" ? x.t : null;
      if (k === null || m.has(k)) return null;
      m.set(k, x);
    }
    return m;
  }

  /** undefined stands for "not there" on any side. */
  function value(b, m, t, ctx, key) {
    if (same(m, t)) return m;
    if (same(m, b)) return t;
    if (same(t, b)) return m;
    if (isObj(m) && isObj(t)) return object(isObj(b) ? b : {}, m, t, ctx);
    const M = keyed(m, key), T = keyed(t, key), B = keyed(b === undefined ? [] : b, key);
    if (M && T && B) return list(B, M, T, ctx);
    ctx.clashes++;
    return m;
  }
  function object(b, m, t, ctx) {
    const out = {}, timed = typeof m.start === "number" && typeof t.start === "number" && typeof m.duration === "number";
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
      if (timed && TIMING.includes(k)) continue;
      const v = value(b[k], m[k], t[k], ctx, k);
      if (v !== undefined) out[k] = v;
    }
    if (timed) {
      const at = (o) => TIMING.map((k) => o[k]);
      const from = same(at(m), at(t)) || same(at(m), at(b)) ? t : m;
      if (from === m && !same(at(t), at(b))) ctx.clashes++;
      for (const k of TIMING) if (from[k] !== undefined) out[k] = from[k];
    }
    return out;
  }
  function list(B, M, T, ctx) {
    const keep = new Map();
    for (const id of new Set([...T.keys(), ...M.keys()])) {
      const v = value(B.get(id), M.get(id), T.get(id), ctx);
      if (v !== undefined) keep.set(id, v);
    }
    // theirs' order, unless only mine reordered; what the other side lacks goes after its neighbour there
    const order = (x) => [...x.keys()].filter((id) => B.has(id) && M.has(id) && T.has(id));
    const onlyMine = same(order(T), order(B)) && !same(order(M), order(B)), both = !same(order(T), order(B)) && !same(order(M), order(B)) && !same(order(M), order(T));
    if (both) ctx.clashes++;
    const [lead, rest] = onlyMine || both ? [M, T] : [T, M];
    const ids = [...lead.keys()];
    let at = -1;
    for (const id of rest.keys()) {
      const i = ids.indexOf(id);
      if (i >= 0) at = i;
      else ids.splice(++at, 0, id);
    }
    return ids.filter((id) => keep.has(id)).map((id) => keep.get(id));
  }

  /** Every sequence in an entry of its own, whichever is open: two documents with different ones open compare. */
  function spread(doc) {
    const act = Seq.activeId(doc), shared = {}, top = {};
    for (const k of Object.keys(doc)) if (k !== "sequences" && k !== "sequence" && k !== "revision") (Seq.KEYS.includes(k) ? top : shared)[k] = doc[k];
    return { act, shared, seqs: Seq.entries(doc).map((s) => ({ id: s.id, name: s.name, timeline: s.id === act ? top : Object.fromEntries(Object.entries(s).filter(([k]) => k !== "id" && k !== "name")) })) };
  }
  function merge(base, mine, theirs) {
    const ctx = { clashes: 0 }, b = spread(base), m = spread(mine), t = spread(theirs);
    const shared = value(b.shared, m.shared, t.shared, ctx);
    let seqs = value(b.seqs, m.seqs, t.seqs, ctx);
    if (!seqs.length) { seqs = m.seqs; ctx.clashes++; }   // each side removed a different one: the person's choice, and never none
    if (seqs.length > Seq.MAX) {   // both added sequences: the outside ones that don't fit wait
      const outsideOnly = (s) => !b.seqs.some((x) => x.id === s.id) && !m.seqs.some((x) => x.id === s.id);
      for (let i = seqs.length - 1; i >= 0 && seqs.length > Seq.MAX; i--) if (outsideOnly(seqs[i])) { seqs = seqs.filter((_, j) => j !== i); ctx.clashes++; }
    }
    // a clip that was kept keeps its file: media one side removed comes back when a clip still uses it
    const used = new Set(), find = (id) => [mine, base, theirs].map((d) => (d.media || []).find((x) => x.id === id)).find(Boolean);
    const scan = (clips) => { for (const c of Array.isArray(clips) ? clips : []) if (c && typeof c.mediaId === "string") used.add(c.mediaId); };
    for (const s of seqs) scan(s.timeline.clips);
    for (const cp of Array.isArray(shared.comps) ? shared.comps : []) scan(cp && cp.clips);
    const media = Array.isArray(shared.media) ? shared.media.slice() : [];
    for (const id of used) if (!media.some((x) => x.id === id) && find(id)) media.push(find(id));
    if (media.length) shared.media = media;
    const want = m.act !== b.act ? m.act : t.act, act = (seqs.find((s) => s.id === want) || seqs.find((s) => s.id === t.act) || seqs[0]).id;
    const out = { ...shared, ...seqs.find((s) => s.id === act).timeline, revision: theirs.revision };
    if (seqs.length > 1 || mine.sequences || theirs.sequences) {
      out.sequences = seqs.map((s) => (s.id === act ? { id: s.id, name: s.name } : { id: s.id, name: s.name, ...s.timeline }));
      out.sequence = act;
    }
    return { doc: clone(out), clashes: ctx.clashes };
  }

  return { merge, same };
});
