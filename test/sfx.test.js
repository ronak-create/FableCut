/* The starter sound effects (library/sfx/starter/): what scripts/make-sfx.js makes is what ships, in git and
   in the npm package, and every one of them is documented and served. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { makeDataDir, startServer } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const STARTER = path.join(ROOT, "library", "sfx", "starter");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
/** The sound names the generator makes: the keys of its SOUNDS table. */
const NAMES = (() => {
  const src = read("scripts/make-sfx.js");
  const table = src.slice(src.indexOf("const SOUNDS = {"), src.indexOf("\n};", src.indexOf("const SOUNDS = {")));
  return [...table.matchAll(/^\s+"([a-z0-9-]+)":/gm)].map((m) => m[1]).sort();
})();

test("the generator's sounds are exactly the files that ship", () => {
  assert.equal(NAMES.length, 30);
  const files = fs.readdirSync(STARTER).sort();
  assert.deepEqual(files, NAMES.map((n) => n + ".mp3").sort());
});

test("each sound is a small mp3 with no tag in front", () => {
  let total = 0;
  for (const n of NAMES) {
    const b = fs.readFileSync(path.join(STARTER, n + ".mp3"));
    // an MPEG audio frame starts right away (no ID3 tag: the files carry no metadata)
    assert.ok(b[0] === 0xff && (b[1] & 0xe0) === 0xe0, `${n}.mp3 should start with an MPEG frame`);
    assert.ok(b.length > 1000 && b.length < 64 * 1024, `${n}.mp3 is ${b.length} bytes`);
    total += b.length;
  }
  assert.ok(total < 512 * 1024, `the set is ${total} bytes`);
});

test("git and npm both carry the starter set", () => {
  const files = JSON.parse(read("package.json")).files;
  assert.ok(files.includes("library/sfx/starter/"), "package.json files should list library/sfx/starter/");
  const ignore = read(".gitignore").split(/\r?\n/);
  const ignored = ignore.indexOf("library/sfx/*"), kept = ignore.indexOf("!library/sfx/starter/");
  assert.ok(ignored >= 0 && kept > ignored, ".gitignore should keep library/sfx/starter/ after ignoring library/sfx/*");
});

test("every sound is documented", () => {
  for (const [doc, text] of [["CLAUDE.md", read("CLAUDE.md")], ["library/sfx/README.md", read("library/sfx/README.md")]])
    for (const n of NAMES) assert.ok(text.includes("`" + n + "`"), `${doc} should list ${n}`);
});

test("a split data dir is seeded with the starter set, served as audio", async (t) => {
  const dir = makeDataDir(t);
  const { base } = await startServer(t, dir, { FABLECUT_NO_FS_WATCH: "1" });
  const listed = (await (await fetch(base + "/api/library?dir=sfx")).json()).map((f) => f.rel);
  for (const n of NAMES) assert.ok(listed.includes("starter/" + n + ".mp3"), `the SFX tab should list starter/${n}.mp3`);
  const res = await fetch(base + "/library/sfx/starter/whoosh-short.mp3");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /audio\/mpeg/);
  const body = Buffer.from(await res.arrayBuffer());
  assert.ok(body.equals(fs.readFileSync(path.join(STARTER, "whoosh-short.mp3"))));
});
