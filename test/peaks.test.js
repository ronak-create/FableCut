/* Fast reloads: HTTP validators on every served file, and waveform peaks made on
   the server (peaks.js, GET /api/peaks).

   The editor used to download and decode every clip on each page load, because
   nothing it fetched could be revalidated. These tests pin down the pieces that
   fixed that: ETag / 304 / If-Range / gzip on static and media files, the peaks
   format, and the peaks cache (an unchanged file is never decoded twice, a
   changed one always is). The ffmpeg parts self-skip without ffmpeg. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { makeDataDir, startServer } = require("./helpers");
const { encodePeaks, decodePeaks, computePeaks, createPeaksCache, peaksKey, PEAKS_PER_SEC } = require("../peaks");
const { pruneCache } = require("../frame-cache");

const NO_WATCH = { FABLECUT_NO_FS_WATCH: "1" };
const hasFfmpeg = () => {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; }
  catch { return false; }
};
/* 2 s of stereo: a loud tone on the left, a quiet one on the right. */
function tone(file, seconds = 2) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}:sample_rate=48000`,
    "-f", "lavfi", "-i", `sine=frequency=660:duration=${seconds}:sample_rate=48000`,
    "-filter_complex", "[0:a]volume=0.8[l];[1:a]volume=0.05[r];[l][r]join=inputs=2:channel_layout=stereo[a]",
    "-map", "[a]", "-c:a", "pcm_s16le", file], { stdio: "ignore" });
}

test("encodePeaks / decodePeaks round-trip, 16-bit, samples 2-byte aligned", () => {
  for (const duration of [0.06, 0.061]) {   // two header lengths: one needs the pad byte
    const data = [Uint16Array.from([0, 1, 65535]), Uint16Array.from([7, 8, 9])];
    const buf = encodePeaks({ channels: 2, rate: PEAKS_PER_SEC, duration, data });
    const hl = buf.readUInt32LE(0);
    assert.equal((4 + hl) % 2, 0);
    JSON.parse(buf.subarray(4, 4 + hl).toString());   // the pad keeps the header valid JSON
    const back = decodePeaks(buf);
    assert.equal(back.channels, 2);
    assert.equal(back.n, 3);
    assert.deepEqual([...back.data[0]], [0, 1, 65535]);
    assert.deepEqual([...back.data[1]], [7, 8, 9]);
  }
});

test("pruneCache prunes another extension and leaves .jpg sidecars alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-prune-"));
  for (let i = 0; i < 5; i++) {
    const f = path.join(dir, `k${i}.pk`);
    fs.writeFileSync(f, "x".repeat(10));
    fs.utimesSync(f, new Date(1000 * i), new Date(1000 * i));
  }
  fs.writeFileSync(path.join(dir, "keep.json"), "{}");
  const r = pruneCache(dir, { maxFiles: 2, maxBytes: 1 << 20, ext: ".pk" });
  assert.equal(r.pruned, 3);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["k3.pk", "k4.pk", "keep.json"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("computePeaks: one bucket per 1/50 s per channel, loudest sample in each", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-"));
  const f = path.join(dir, "tone.wav");
  tone(f, 2);
  const r = await computePeaks(f, { channels: 2, sampleRate: 48000 });
  assert.equal(r.channels, 2);
  assert.ok(Math.abs(r.duration - 2) < 0.01, `duration ${r.duration}`);
  assert.ok(Math.abs(r.data[0].length - 2 * PEAKS_PER_SEC) <= 1, `buckets ${r.data[0].length}`);
  const mid = Math.floor(r.data[0].length / 2);
  // ffmpeg's sine source has an amplitude of 1/8: 0.8 → 0.1, 0.05 → 0.00625
  assert.ok(Math.abs(r.data[0][mid] / 65535 - 0.1) < 0.005, `left ${r.data[0][mid] / 65535}`);
  assert.ok(Math.abs(r.data[1][mid] / 65535 - 0.00625) < 0.001, `right ${r.data[1][mid] / 65535}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("peaks cache: an unchanged file is decoded once; an overwritten one again", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-"));
  const f = path.join(dir, "tone.wav");
  tone(f, 1);
  let probes = 0;
  const cache = createPeaksCache({ dir: path.join(dir, "peaks"), probe: async () => { probes++; return { audioChannels: 2, sampleRate: 48000 }; } });
  const a = await cache.get(f);
  const b = await cache.get(f);
  assert.equal(probes, 1);
  assert.equal(a.etag, b.etag);
  assert.ok(a.buf.equals(b.buf));
  tone(f, 2);
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  const c = await cache.get(f);
  assert.equal(probes, 2);
  assert.notEqual(c.etag, a.etag);
  assert.ok(decodePeaks(c.buf).n > decodePeaks(a.buf).n);
  assert.equal(decodePeaks(c.buf).srcChannels, 2);
  const blind = createPeaksCache({ dir: path.join(dir, "blind") });
  assert.equal(decodePeaks((await blind.get(f)).buf).srcChannels, undefined, "no ffprobe: the file's own count is unknown");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("peaks cache: a file replaced while it is decoded is decoded again, never stored under the old key", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-"));
  const f = path.join(dir, "tone.wav"), out = path.join(dir, "peaks");
  tone(f, 1);
  const old = peaksKey(f, fs.statSync(f));
  let probes = 0, always = false;
  const probe = async () => {   // runs between the first stat and the decode
    if (++probes === 1 || always) { tone(f, 2); fs.utimesSync(f, new Date(), new Date(Date.now() + 5000 * probes)); }
    return { audioChannels: 2, sampleRate: 48000 };
  };
  const cache = createPeaksCache({ dir: out, probe });
  const r = await cache.get(f);
  assert.equal(probes, 2);
  assert.equal(r.etag, await cache.etagFor(f));
  assert.ok(Math.abs(decodePeaks(r.buf).n - 2 * PEAKS_PER_SEC) <= 1);
  assert.deepEqual(fs.readdirSync(out), [peaksKey(f, fs.statSync(f)) + ".pk"]);
  assert.ok(!fs.existsSync(path.join(out, old + ".pk")));
  // One that never settles is an error, not an endless loop.
  always = true;
  tone(f, 1);
  await assert.rejects(cache.get(f), /keeps changing/);
  fs.rmSync(dir, { recursive: true, force: true });
});

/* A stand-in ffmpeg: logs its start and end, and writes 0.1 s of silence. */
const posix = process.platform !== "win32";
function fakeFfmpeg(dir, body) {
  const f = path.join(dir, "ffmpeg.sh");
  fs.writeFileSync(f, "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
  return f;
}

test("peaks cache: only a few files are decoded at once, whoever asks", { skip: !posix && "needs sh" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-")), log = path.join(dir, "log");
  const ffmpeg = fakeFfmpeg(dir, `echo + >> "${log}"; sleep 0.1; head -c 38400 /dev/zero; echo - >> "${log}"`);
  const files = [...Array(7).keys()].map((i) => { const f = path.join(dir, i + ".wav"); fs.writeFileSync(f, "x"); return f; });
  const cache = createPeaksCache({ dir: path.join(dir, "peaks"), ffmpeg, concurrency: 2 });
  await Promise.all(files.map((f) => cache.get(f)));
  let now = 0, most = 0;
  const lines = fs.readFileSync(log, "utf8").trim().split("\n");
  for (const l of lines) { now += l === "+" ? 1 : -1; most = Math.max(most, now); }
  assert.equal(lines.length, 14, "every file was decoded");
  assert.ok(most <= 2, `${most} at once`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("peaks cache: a stalled ffmpeg is stopped and frees its slot", { skip: !posix && "needs sh" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-"));
  const f = path.join(dir, "a.wav"), g = path.join(dir, "b.wav");
  fs.writeFileSync(f, "x"); fs.writeFileSync(g, "x");
  const pids = path.join(dir, "pids");
  const ffmpeg = fakeFfmpeg(dir, `echo $$ >> "${pids}"; exec sleep 30`);
  const cache = createPeaksCache({ dir: path.join(dir, "peaks"), ffmpeg, concurrency: 1, stallMs: 1000 });
  const r = await Promise.allSettled([cache.get(f), cache.get(g)]);
  for (const x of r) assert.match(String(x.reason), /stopped responding/);
  const started = fs.readFileSync(pids, "utf8").trim().split("\n").map(Number);
  assert.equal(started.length, 2);
  const running = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { if (e.code === "ESRCH") return false; throw e; } };
  for (let i = 0; i < 100 && started.some(running); i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(started.filter(running), [], "the stalled processes are gone");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a missing or broken file is never taken for one with no audio, whatever its name", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-"));
  const cache = createPeaksCache({ dir: path.join(dir, "peaks") });
  fs.writeFileSync(path.join(dir, "no audio.mp4"), Buffer.alloc(20000, 7));
  for (const n of ["no audio.wav", "no audio.mp4"]) await assert.rejects(cache.get(path.join(dir, n)), (e) => e.code !== "NO_AUDIO", n);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("two versions of a file within the same millisecond get different peaks keys", () => {
  const st = { size: 9, mtimeMs: 1000, ctimeMs: 1000.927 };
  assert.notEqual(peaksKey("/a.wav", st), peaksKey("/a.wav", { ...st, ctimeMs: 1000.9558 }));
});

test("a file replaced by one of the same size and mtime gets a new peaks key", { skip: !posix && "ctime differs" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-")), f = path.join(dir, "a.wav"), when = new Date(1e12);
  const write = (s) => { fs.writeFileSync(f, s); fs.utimesSync(f, when, when); return fs.statSync(f); };
  const a = write("one");
  await new Promise((r) => setTimeout(r, 20));
  const b = write("two");
  assert.deepEqual([a.size, a.mtimeMs], [b.size, b.mtimeMs]);
  assert.notEqual(peaksKey(f, a), peaksKey(f, b));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a mono file replaced by a stereo one of the same size and mtime gets stereo peaks", { skip: (!posix || !hasFfmpeg()) && "needs ffmpeg, and ctime" }, async () => {
  const { probeFile } = require("../media-probe");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fc-peaks-")), f = path.join(dir, "a.wav"), when = new Date(1e12);
  const write = (channels) => {   // a second of 16-bit silence, or half a second when stereo: the same bytes on disk
    const h = Buffer.alloc(44), n = 96000;
    h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
    h.writeUInt16LE(channels, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000 * channels, 28);
    h.writeUInt16LE(2 * channels, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
    fs.writeFileSync(f, Buffer.concat([h, Buffer.alloc(n)])); fs.utimesSync(f, when, when);
  };
  const cache = createPeaksCache({ dir: path.join(dir, "peaks"), probe: probeFile });
  write(1);
  assert.equal(decodePeaks((await cache.get(f)).buf).channels, 1);
  await new Promise((r) => setTimeout(r, 20));
  write(2);
  assert.equal(decodePeaks((await cache.get(f)).buf).channels, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("static and media files: ETag + 304, If-Range, suffix ranges, 416, gzip for app files", async (t) => {
  const dir = makeDataDir(t);
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  const bytes = Buffer.alloc(5000, 7);
  fs.writeFileSync(path.join(dir, "media", "clip.mp4"), bytes);
  const { base } = await startServer(t, dir, NO_WATCH);

  const first = await fetch(base + "/media/clip.mp4");
  assert.equal(first.status, 200);
  const etag = first.headers.get("etag");
  assert.ok(etag, "an ETag");
  assert.ok(first.headers.get("last-modified"));
  assert.equal(first.headers.get("cache-control"), "no-cache");
  assert.equal((await first.arrayBuffer()).byteLength, 5000);

  const again = await fetch(base + "/media/clip.mp4", { headers: { "If-None-Match": etag } });
  assert.equal(again.status, 304);

  const head = await fetch(base + "/media/clip.mp4", { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), "5000");
  assert.equal(head.headers.get("etag"), etag);

  // If-Range: media has a strong ETag, so a browser holding part of a video gets just the part it asks for.
  assert.match(etag, /^"/);
  const strong = await fetch(base + "/media/clip.mp4", { headers: { Range: "bytes=10-19", "If-Range": etag } });
  assert.equal(strong.status, 206);
  assert.equal((await strong.arrayBuffer()).byteLength, 10);
  // An app file's tag covers its plain and gzipped bodies: weak, and it never authorises a part.
  const appTag = (await fetch(base + "/app.js", { method: "HEAD" })).headers.get("etag");
  assert.match(appTag, /^W\//);
  const weak = await fetch(base + "/app.js", { headers: { Range: "bytes=10-19", "If-Range": appTag } });
  assert.equal(weak.status, 200, "a weak ETag never authorises a partial response");
  await weak.arrayBuffer();
  const part = await fetch(base + "/media/clip.mp4", { headers: { Range: "bytes=10-19", "If-Range": first.headers.get("last-modified") } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
  const stale = await fetch(base + "/media/clip.mp4", { headers: { Range: "bytes=10-19", "If-Range": 'W/"old"' } });
  assert.equal(stale.status, 200, "a stale If-Range gets the whole file");
  await stale.arrayBuffer();
  const tail = await fetch(base + "/media/clip.mp4", { headers: { Range: "bytes=-100" } });
  assert.equal(tail.status, 206);
  assert.equal(tail.headers.get("content-range"), "bytes 4900-4999/5000");
  await tail.arrayBuffer();
  const past = await fetch(base + "/media/clip.mp4", { headers: { Range: "bytes=9000-" } });
  assert.equal(past.status, 416);

  // A changed file gets a new tag, so the old one no longer matches.
  fs.writeFileSync(path.join(dir, "media", "clip.mp4"), Buffer.alloc(6000, 1));
  const changed = await fetch(base + "/media/clip.mp4", { headers: { "If-None-Match": etag } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get("etag"), etag);
  await changed.arrayBuffer();

  // A file put in place with an old mtime is still new to a client that only knows the date.
  if (posix) {
    const f = path.join(dir, "media", "clip.mp4"), old = new Date(1e12);
    fs.utimesSync(f, old, old);
    for (const [headers, status] of [[{ "If-Modified-Since": old.toUTCString() }, 200], [{ Range: "bytes=10-19", "If-Range": old.toUTCString() }, 200]]) {
      const r = await fetch(base + "/media/clip.mp4", { headers });
      assert.equal(r.status, status);
      await r.arrayBuffer();
    }
  }

  // App files are gzipped for clients that accept it (fetch decodes it transparently).
  const http = require("node:http");
  const raw = await new Promise((resolve, reject) => {
    http.get(base + "/app.js", { headers: { "Accept-Encoding": "gzip" } }, (res) => {
      const parts = []; res.on("data", (c) => parts.push(c)); res.on("end", () => resolve({ res, body: Buffer.concat(parts) }));
    }).on("error", reject);
  });
  assert.equal(raw.res.headers["content-encoding"], "gzip");
  assert.equal(raw.res.headers["vary"], "Accept-Encoding");
  const plain = fs.readFileSync(path.join(__dirname, "..", "app.js"));
  assert.ok(zlib.gunzipSync(raw.body).equals(plain));
  const cond = await fetch(base + "/app.js", { headers: { "If-None-Match": raw.res.headers.etag } });
  assert.equal(cond.status, 304);
  // gzip;q=0 refuses gzip.
  for (const ae of ["identity, gzip;q=0", "gzip; q=0.000", "gzip ;q=0, *;q=1", "*;q=0"]) {
    const refused = await new Promise((resolve, reject) => {
      http.get(base + "/app.js", { headers: { "Accept-Encoding": ae } }, (res) => { res.resume(); res.on("end", () => resolve(res)); }).on("error", reject);
    });
    assert.equal(refused.headers["content-encoding"], undefined, ae);
  }

  // Media, library and export files are never gzipped (each compressed copy would stay in memory).
  for (const d of ["media", "library", "exports"]) {
    fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.writeFileSync(path.join(dir, d, "notes.json"), JSON.stringify({ pad: "x".repeat(4000) }));
    const r = await new Promise((resolve, reject) => {
      http.get(`${base}/${d}/notes.json`, { headers: { "Accept-Encoding": "gzip" } }, (res) => { res.resume(); res.on("end", () => resolve(res)); }).on("error", reject);
    });
    assert.equal(r.statusCode, 200, d);
    assert.equal(r.headers["content-encoding"], undefined, d);
  }

  // If-None-Match: a list of tags, the * wildcard, and a comma or * inside a quoted tag.
  const tag = raw.res.headers.etag;
  for (const [inm, status] of [[`"x", ${tag}`, 304], ["*", 304], ['"a,*,b"', 200]]) {
    const r = await fetch(base + "/app.js", { headers: { "If-None-Match": inm } });
    assert.equal(r.status, status, inm);
    await r.arrayBuffer();
  }

  // A malformed percent-escape is a 400, not a crash.
  const bad = await new Promise((resolve, reject) => {
    http.get(base + "/%", (res) => { res.resume(); res.on("end", () => resolve(res)); }).on("error", reject);
  });
  assert.equal(bad.statusCode, 400);
  const alive = await fetch(base + "/app.js", { method: "HEAD" });
  assert.equal(alive.status, 200, "the server is still up");
});

test("GET /api/peaks: the envelope, a 304 on reload, 422 for a file with no sound, 404 outside media", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async (t) => {
  const dir = makeDataDir(t);
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  tone(path.join(dir, "media", "tone.wav"), 1);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x36:d=1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, "media", "silent.mp4")], { stdio: "ignore" });
  const { base } = await startServer(t, dir, NO_WATCH);

  const head = await fetch(base + "/api/peaks?src=" + encodeURIComponent("/media/tone.wav"), { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "analysis", "peaks")), "HEAD decodes nothing");

  const r = await fetch(base + "/api/peaks?src=" + encodeURIComponent("/media/tone.wav"));
  assert.equal(r.status, 200);
  const etag = r.headers.get("etag");
  assert.equal(head.headers.get("etag"), etag);
  const p = decodePeaks(Buffer.from(await r.arrayBuffer()));
  assert.equal(p.channels, 2);
  assert.ok(Math.abs(p.n - PEAKS_PER_SEC) <= 1);
  assert.ok(fs.readdirSync(path.join(dir, "analysis", "peaks")).some((n) => n.endsWith(".pk")), "cached on disk");

  const again = await fetch(base + "/api/peaks?src=" + encodeURIComponent("/media/tone.wav"), { headers: { "If-None-Match": etag } });
  assert.equal(again.status, 304);

  const silent = await fetch(base + "/api/peaks?src=" + encodeURIComponent("/media/silent.mp4"));
  assert.equal(silent.status, 422);
  assert.match((await silent.json()).error, /no audio/);

  const outside = await fetch(base + "/api/peaks?src=" + encodeURIComponent("/media/../server.js"));
  assert.equal(outside.status, 404);
  await outside.text();

  const malformed = await fetch(base + "/api/peaks?src=%25");   // src = "%": not a valid escape
  assert.equal(malformed.status, 404);
  await malformed.text();
});

test("GET /api/frame answers a repeat request for the same frame with a 304", { skip: !hasFfmpeg() && "ffmpeg not installed" }, async (t) => {
  const dir = makeDataDir(t);
  fs.mkdirSync(path.join(dir, "media"), { recursive: true });
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=64x36:d=1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(dir, "media", "v.mp4")], { stdio: "ignore" });
  const { base } = await startServer(t, dir, NO_WATCH);
  const u = base + "/api/frame?src=" + encodeURIComponent("/media/v.mp4") + "&t=0.5&w=160";
  const a = await fetch(u);
  assert.equal(a.status, 200);
  await a.arrayBuffer();
  const b = await fetch(u, { headers: { "If-None-Match": a.headers.get("etag") } });
  assert.equal(b.status, 304);
});

/* The thumbnail code from app.js, with the browser and the server stubbed. */
function loadThumbs(stubs) {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const start = app.indexOf("let serverMediaToolsP = null;");
  const end = app.indexOf("let thumbRenderQueued", start);
  assert.ok(start >= 0 && end > start, "thumbnail code markers exist");
  const env = {
    runtime: { projectGen: 1, mediaAux: new Map() },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ available: true }) }),
    getMedia: () => undefined, isCrossOriginSrc: () => false, scheduleThumbRender: () => {}, loadImage: async () => ({}),
    probeAV: async () => { throw new Error("no metadata"); },
    grabThumbInTab: async () => assert.fail("the server makes it"),
    ...stubs,
  };
  const api = new Function(...Object.keys(env), `${app.slice(start, end)}; return { serverMediaTools, grabThumb, loadServerThumb, thumbVersion };`)(...Object.values(env));
  return { ...api, aux: (id) => env.runtime.mediaAux.get(id), runtime: env.runtime };
}

test("a bin thumbnail's URL is safe inside url('…') when the file name has an apostrophe", async () => {
  const t = loadThumbs();
  const src = "/media/Ronak's clip.mp4";
  await t.grabThumb({ id: "m", src, duration: 4 });
  const url = t.aux("m").thumb;
  assert.ok(!url.includes("'"), url);
  assert.equal(new URL(url, "http://localhost").searchParams.get("src"), src);
});

test("a thumbnail is dropped if undo or a sync put another file under its media id meanwhile", async () => {
  let now = "/media/old.mp4", answer;
  const t = loadThumbs({ getMedia: (id) => ({ id, src: now }), probeAV: () => new Promise((r) => { answer = r; }) });
  const p = t.grabThumb({ id: "m", kind: "video", src: "/media/old.mp4" });
  await new Promise((r) => setTimeout(r, 5));
  now = "/media/new.mp4";
  answer({ duration: 4 });
  await p;
  assert.equal(t.aux("m"), undefined);
});

test("a file reloaded under the same name gets a new thumbnail URL", async () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const start = app.indexOf("function reloadMediaSource(m, oldSrc) {"), end = app.indexOf("/** Point a media entry", start);
  assert.ok(start >= 0 && end > start, "reloadMediaSource markers exist");
  const t = loadThumbs(), m = { id: "m", kind: "video", src: "/media/a.mp4", duration: 4 };
  await t.grabThumb(m);
  const before = t.aux("m").thumb;
  Object.assign(t.runtime, { clipEls: new Map(), riveInst: new Map(), rivePending: new Map(), wavePeaks: new Map(), audioBufs: new Map([[m.src, "old audio"]]) });
  const noop = () => {};
  const env = { runtime: t.runtime, thumbVersion: t.thumbVersion, grabThumb: t.grabThumb, proxyStatus: new Map(), state: { source: {} },
    releaseClipEl: noop, riveDelete: noop, seekMediaWhilePaused: noop, loadMediaMetadata: async () => {}, ensureWave: noop, renderBin: noop, refreshProxyStatus: noop };
  new Function(...Object.keys(env), `${app.slice(start, end)}; return reloadMediaSource;`)(...Object.values(env))(m);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(t.aux("m").thumb);
  assert.notEqual(t.aux("m").thumb, before);
  assert.equal(t.runtime.audioBufs.size, 0, "the old file's decoded audio is not exported");
});

test("a thumbnail of a file with no known length reads the length first", async () => {
  const at = async (stubs) => {
    const t = loadThumbs(stubs);
    await t.grabThumb({ id: "m", kind: "video", src: "/media/a.mp4" });
    return new URL(t.aux("m").thumb, "http://localhost").searchParams.get("t");
  };
  assert.equal(await at({ probeAV: async () => ({ duration: 0.4 }) }), "0.2");
  assert.equal(await at({ probeAV: async () => ({ duration: 9 }) }), "0.5");
  assert.equal(await at({}), "0");
});

test("a failed ffmpeg check is asked again; a real answer is kept", async () => {
  const replies = [() => { throw new Error("offline"); }, () => ({ ok: false, status: 503 }),
    () => ({ ok: true, status: 200, json: async () => ({ available: true }) })];
  let asked = 0;
  const t = loadThumbs({ fetch: async () => replies[asked++]() });
  assert.deepEqual([await t.serverMediaTools(), await t.serverMediaTools(), await t.serverMediaTools(), await t.serverMediaTools()],
    [false, false, true, true]);
  assert.equal(asked, 3);
  for (const no of [{ ok: true, status: 200, json: async () => ({ available: false }) }, { ok: false, status: 404 }]) {
    let n = 0;
    const s = loadThumbs({ fetch: async () => { n++; return no; } });
    assert.equal(await s.serverMediaTools(), false);
    assert.equal(await s.serverMediaTools(), false);
    assert.equal(n, 1, "a definite no is remembered");
  }
});

test("a thumbnail the server can't make falls back to the tab, once", async () => {
  const m = { id: "m", src: "/media/a.mp4", duration: 4 };
  let loads = 0, grabs = 0;
  const t = loadThumbs({ loadImage: async () => { loads++; throw new Error("500"); }, grabThumbInTab: async () => { grabs++; } });
  await t.grabThumb(m);
  assert.equal(loads, 0, "nothing is requested until it is shown");
  const url = t.aux("m").thumb;
  const [a, b] = await Promise.all([t.loadServerThumb(m, url), t.loadServerThumb(m, url)]);
  assert.deepEqual([a, b, loads, grabs], [false, false, 1, 1]);
  assert.equal(t.aux("m").thumb, undefined);
  await t.grabThumb(m);
  assert.equal(grabs, 2, "asked again, it goes straight to the tab");
  assert.equal(t.aux("m").thumb, undefined);
  // Another project opened while it loaded: its media is left alone.
  let fail, grabsNew = 0;
  const o = loadThumbs({ loadImage: () => new Promise((_, rej) => { fail = rej; }), grabThumbInTab: async () => { grabsNew++; } });
  await o.grabThumb(m);
  const p = o.loadServerThumb(m, o.aux("m").thumb);
  const failOld = fail;
  o.runtime.projectGen++;
  // The new project shows the same file: its own request, and its own fallback.
  o.runtime.mediaAux.set("m", { thumb: o.aux("m").thumb });
  const q = o.loadServerThumb(m, o.aux("m").thumb), failNew = fail;
  failOld(new Error("500"));
  assert.equal(await p, false);
  assert.ok(o.aux("m").thumb);
  assert.equal(grabsNew, 0);
  failNew(new Error("500"));
  assert.equal(await q, false);
  assert.equal(grabsNew, 1);
});

/* loadWave from app.js, with the server and the tab's decoder stubbed. */
function loadWaveWith(stubs) {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const start = app.indexOf("async function loadWave(m, src) {"), end = app.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start, "loadWave markers exist");
  const env = { runtime: { wavePeaks: new Map(), audioBufs: new Map() }, state: {}, fetchServerPeaks: async () => undefined,
    getAudioBuffer: async () => assert.fail("the server has the peaks"), peaksFromBuffer: (b) => ({ channels: Array(b.numberOfChannels).fill("tab"), max: "tab" }), ...stubs };
  return { runtime: env.runtime, loadWave: new Function(...Object.keys(env), `${app.slice(start, end)}; return loadWave;`)(...Object.values(env)) };
}

test("a file's channel count never comes from the server's peaks, which may be mixed down", async () => {
  const count = async (m, stubs) => {
    const t = loadWaveWith(stubs);
    t.runtime.wavePeaks.set("m", { src: "/media/six.mp4", pending: true });
    await t.loadWave(Object.assign(m, { id: "m", src: "/media/six.mp4" }), "/media/six.mp4");
    assert.ok(t.runtime.wavePeaks.get("m").channels, "the waveform is there");
    return m.channels;
  };
  const server = { fetchServerPeaks: async () => ({ channels: ["l", "r"], max: "m" }) };
  assert.equal(await count({}, server), undefined, "ffprobe couldn't tell: left for detectChannelCount");
  assert.equal(await count({}, { fetchServerPeaks: async () => ({ channels: Array(6).fill("c"), max: "m", srcChannels: 6 }) }), 6, "ffprobe knows");
  assert.equal(await count({ audioChannels: 2 }, server), undefined, "the count saved in the project may be an older file's");
  assert.equal(await count({}, { getAudioBuffer: async () => ({ numberOfChannels: 6 }) }), 6, "decoded in the tab");
});

test("linked stems follow the file as it is now, not the channel count saved in the project", async () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8").replace(/\r\n/g, "\n");
  const start = app.indexOf("async function detectChannelCount(m) {"), end = app.indexOf("/* Keep a video clip's linked", start);
  assert.ok(start >= 0 && end > start, "detectChannelCount markers exist");
  const detect = (m, { info = null, decoded = 6, connected = true } = {}) => {
    const env = { state: { connected }, getAudioBuffer: async () => ({ numberOfChannels: decoded }),
      fetch: async (url, o) => ({ ok: true, json: async () => ({ info: { [JSON.parse(o.body).srcs[0]]: info } }) }) };
    return new Function(...Object.keys(env), `${app.slice(start, end)}; return detectChannelCount;`)(...Object.values(env))(m);
  };
  const saved = () => ({ id: "m", src: "/media/a.mp4", size: 1, audioChannels: 2 });   // probed when a.mp4 was stereo
  assert.equal(await detect(saved(), { info: { audioChannels: 6 }, decoded: 0 }), 6, "ffprobe is asked again, no decode");
  assert.equal(await detect(saved(), { info: { size: 9 } }), 6, "no ffprobe: decoded");
  assert.equal(await detect(saved(), { connected: false }), 6, "no server: decoded");
  assert.equal(await detect({ ...saved(), channels: 4 }), 4, "already known");
});

test("a waveform decode that ends late leaves the reloaded file's decode alone", async () => {
  const m = { id: "m", src: "/media/a.wav" }, ends = [];
  const t = loadWaveWith({ getAudioBuffer: () => {
    if (!t.runtime.audioBufs.has(m.src)) t.runtime.audioBufs.set(m.src, new Promise((r) => ends.push(r)));
    return t.runtime.audioBufs.get(m.src);
  } });
  t.runtime.wavePeaks.set("m", { src: m.src, pending: true });
  const old = t.loadWave(m, m.src);
  await new Promise(setImmediate);
  const fresh = Promise.resolve("the new file's audio");
  t.runtime.audioBufs.set(m.src, fresh);   // reloaded, and an export asked for the new file
  ends[0]({ numberOfChannels: 2 });
  await old;
  assert.equal(t.runtime.audioBufs.get(m.src), fresh);
});

test("a waveform that arrives after its file was reloaded doesn't replace the new one", async () => {
  const answers = [], m = { id: "m", src: "/media/a.wav" };
  const t = loadWaveWith({ fetchServerPeaks: () => new Promise((r) => answers.push(r)) });
  const ask = () => { t.runtime.wavePeaks.set("m", { src: m.src, pending: true }); return t.loadWave(m, m.src); };
  const old = ask(), now = ask();   // same id and URL, another file on disk
  answers[1]({ channels: ["new"], max: "new" });
  await now;
  answers[0]({ channels: ["old"], max: "old" });
  await old;
  assert.equal(t.runtime.wavePeaks.get("m").max, "new");
});

test("a frame grabbed in the tab is dropped if the clip was relinked meanwhile", async () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const start = app.indexOf("async function grabThumbInTab(m) {");
  const stale = /^const thumbStale = .*$/m.exec(app)[0];
  const end = app.indexOf("/* ── Audio decoding", start);
  assert.ok(start >= 0 && end > start, "grabThumbInTab markers exist");
  for (const relinked of ["", "in place", "by undo"]) {
    const runtime = { projectGen: 1, mediaAux: new Map() }, m = { id: "m", src: "/media/old.mp4" };
    let entry = m;
    const video = {
      duration: 4,
      set onloadeddata(f) { setImmediate(f); },
      set onseeked(f) { setImmediate(() => { if (relinked === "in place") m.src = "/media/new.mp4"; else if (relinked) entry = { ...m, src: "/media/new.mp4" }; f(); }); },
    };
    const canvas = { getContext: () => ({ drawImage() {} }), toDataURL: () => "data:frame" };
    const grab = new Function("runtime", "getMedia", "document", "isCrossOriginSrc", "renderBin", "state", `${stale}\n${app.slice(start, end)}; return grabThumbInTab;`)(
      runtime, () => entry, { createElement: (t) => (t === "video" ? video : canvas) }, () => false, () => {}, {});
    await grab(m);
    assert.equal(runtime.mediaAux.get("m")?.thumb, relinked ? undefined : "data:frame");
    assert.equal(video.src, "", "the video is let go");
  }
});

test("the static route never serves analysis/ when the data dir is the app folder", async (t) => {
  /* A copy of the app that is its own data dir, as in a plain checkout. */
  const root = path.join(__dirname, ".."), dir = fs.mkdtempSync(path.join(os.tmpdir(), "fablecut-test-"));
  for (const n of fs.readdirSync(root)) if (/\.(js|json|html|css)$/.test(n) && n !== "project.json") fs.copyFileSync(path.join(root, n), path.join(dir, n));
  fs.mkdirSync(path.join(dir, "analysis", "peaks"), { recursive: true });
  fs.writeFileSync(path.join(dir, "analysis", "peaks", "k.pk"), "secret");
  fs.mkdirSync(path.join(dir, "test"));
  fs.copyFileSync(path.join(__dirname, "helpers.js"), path.join(dir, "test", "helpers.js"));   // it starts the server beside it
  const { base } = await require(path.join(dir, "test", "helpers.js")).startServer(t, dir, NO_WATCH);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));   // after the server stops: it runs inside dir, which Windows can't remove while in use
  const app = await fetch(base + "/app.js", { method: "HEAD" });
  assert.equal(app.status, 200, "app files are still served");
  for (const p of ["/analysis/peaks/k.pk", "/Analysis/peaks/k.pk"]) assert.equal((await fetch(base + p)).status, 404, p);
});
