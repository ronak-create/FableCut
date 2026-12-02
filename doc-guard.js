/* What a project.json may carry where the editor expects a word or a number.

   A project can come from anywhere: a shared file, a template, an agent. Text
   people write (names, titles, notes, credits, tags) may hold any character and
   is escaped wherever it is shown. Nothing else in a project is prose: an id, a
   kind, a colour, an option name, a size never needs the characters markup is
   made of, so they are taken out here, once, as a document is loaded. In an id
   each of them becomes a character of its own instead, in every reference too:
   two ids that differ still differ, and a reference still finds its item.
   Well-formed projects come through unchanged.

   clean(doc) works in place and returns doc: a project, a saved template or
   preset, or a list of them. Loaded by the editor as a plain script (global
   `FableCutGuard`) and required by the tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FableCutGuard = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // text people write, or copy from somewhere: kept exactly, escaped where it is shown
  const PROSE = new Set(["name", "text", "label", "title", "note", "notes", "description", "artist", "author", "creator", "copyright", "date", "keywords",
    "filename", "caption", "license", "licenseUrl", "attribution", "credit", "source", "url", "link", "landing", "src", "tags", "placeholder", "default", "group",
    "why", "reason", "words"]);
  const MARKUP = /[<>"'`\u0000-\u0008\u000b-\u001f]/g;
  const IN_FONT = /[<>"`\u0000-\u0008\u000b-\u001f]/g;      // a family name may have an apostrophe
  const IN_WORD = /[<>"'`&\\\u0000-\u001f]/g;
  // a colour as CSS writes it, or a plain word ("red", or a delivery colour such as "bt709")
  const COLOR = /^(#[0-9a-f]{3,8}|[a-z][a-z0-9-]{1,30}|(rgb|hsl)a?\([\d\s.,%/a-z+-]{3,60}\))$/i;
  // names in the document: ids and the references to them alike (a template's target is "<clip id>:<path>")
  const IDS = new Set(["id", "ids", "mediaId", "clipId", "compId", "folderId", "parentId", "linkGroup", "linkedId", "parent", "track", "out", "sequence", "media",
    "derivedFrom", "matteTrack", "targets"]);
  const WORDS = new Set(["kind", "type"]);                  // names in the editor's own lists
  const SIZES = new Set(["width", "height", "fps"]);
  const isColorKey = (k) => /colou?r\d?$/i.test(k) || k === "background" || k === "fill" || k === "stroke";
  const DEPTH = 60;

  const strip = (s, re) => s.replace(re, "");
  /** One character for one (a braille pattern per code, or the same place in a later block), so an id keeps its length. */
  const word = (s, block = 0x2800) => s.replace(IN_WORD, (c) => String.fromCharCode(block + c.charCodeAt(0)));

  function clean(doc) {
    const ids = new Map(), taken = new Set();                // id as written → as loaded · every id the document has
    allIds(doc, taken, 0);
    ids.taken = taken;
    for (const id of [...taken]) rename(id, ids);            // first, so that a reference is found under any key
    walk(doc, "", 0, ids);
    return doc;
  }
  function allIds(o, taken, depth) {
    if (!o || typeof o !== "object" || depth > DEPTH) return;
    if (!Array.isArray(o) && typeof o.id === "string") taken.add(o.id);
    for (const k of Object.keys(o)) allIds(o[k], taken, depth + 1);
  }
  /** An id, or a reference to one: the same answer for both, and never another item's id. */
  function rename(s, ids) {
    if (ids.has(s)) return ids.get(s);
    let to = word(s);
    if (to === s) return s;
    for (let block = 0x2900; ids.taken.has(to) && block < 0xd800; block += 0x100) to = word(s, block);
    while (ids.taken.has(to)) to += "\u28ff";                // every block taken (a file made for it): longer, but its own
    ids.taken.add(to);
    ids.set(s, to);
    return to;
  }
  function target(s, ids) {                                  // "<clip id>:<path>"
    const i = s.indexOf(":");
    return i < 0 ? rename(s, ids) : rename(s.slice(0, i), ids) + word(s.slice(i));
  }
  function text(v, k, ids) {
    if (PROSE.has(k)) return v;
    if (/^font/i.test(k)) return strip(v, IN_FONT);         // never a reference, even when an id reads the same
    if (k === "targets") return target(v, ids);
    if (IDS.has(k) || /Tracks$/.test(k) || ids.has(v)) return rename(v, ids);
    return strip(v, WORDS.has(k) ? IN_WORD : MARKUP);
  }
  function walk(o, key, depth, ids) {
    if (!o || typeof o !== "object") return;
    if (depth > DEPTH) { for (const k of Object.keys(o)) delete o[k]; return; }   // nothing real is nested that deep
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) if (typeof o[i] === "string") { const t = text(o[i], key, ids); if (t !== o[i]) o[i] = t; } else walk(o[i], key, depth + 1, ids);
      return;
    }
    if (o.type === "media" && ids.has(o.default)) o.default = ids.get(o.default);   // a template field's file; other defaults are text
    for (let k of Object.keys(o)) {
      const v = o[k];
      if (ids.has(k)) { delete o[k]; k = ids.get(k); o[k] = v; }        // a table with a row per id
      if (strip(k, MARKUP) !== k) { delete o[k]; continue; }   // the editor prints property and channel names
      if (typeof v !== "string") { walk(v, k, depth + 1, ids); continue; }
      if (SIZES.has(k)) { const n = parseFloat(v); if (Number.isFinite(n)) o[k] = n; else delete o[k]; }
      else if (isColorKey(k)) { if (v && !COLOR.test(v.trim())) delete o[k]; }   // its default takes over
      else { const t = text(v, k, ids); if (t !== v) o[k] = t; }
    }
  }

  return { clean, word, COLOR, PROSE };
});
