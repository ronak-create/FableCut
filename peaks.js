/* ═══════════════════════════════════════════════════════════════════════════
   Waveform peaks, computed once on the server and cached on disk.

   The editor used to fetch every audio and video file whole and decode it to
   float32 PCM in the tab just to draw its waveform — on every page load, for
   every file in the bin, and it kept the decoded audio in memory for good.
   A few hundred clips meant a gigabyte over the wire and as much again in RAM.

   Here ffmpeg streams the file's audio once, we keep the loudest sample of
   every 1/PEAKS_PER_SEC second per channel (the same envelope the editor
   drew), and store it as bytes: a 10-minute stereo file is ~60 KB. The cache
   key is the file's path + size + mtime + ctime, so an overwritten file (a new take,
   noise reduction) is measured again and an unchanged one never is.

   Wire/disk format (one buffer):
     u32 LE  header length H
     H bytes JSON {v, channels, rate, duration, n, srcChannels}
                            srcChannels: how many the file has, only when ffprobe
                            says; without it the peaks are mixed to stereo
     channels × n × u16 LE  peak per bucket, 0–65535 (= |sample| × 65535);
                            16 bits so a music bed at −40 dB still has a shape
   ═══════════════════════════════════════════════════════════════════════════ */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pruneCache } = require("./frame-cache");

const PEAKS_PER_SEC = 50;   // must match WAVE_PEAKS_PER_SEC in app.js
const FORMAT_VERSION = 2;
/* Peak files are small (tens of KB), so keep many: every clip in a big project. */
const MAX_FILES = 5000;
const MAX_BYTES = 256 * 1024 * 1024;
/* Decoding shares the machine with editing and exports: a few at a time whoever asks, and an
   ffmpeg that has produced nothing for a while is stopped (no limit on a long file that moves). */
const DECODE_CONCURRENCY = 4;
const STALL_MS = 60e3;

function limiter(max) {
  let active = 0;
  const waiting = [];
  return async (job) => {
    if (active < max) active++;
    else await new Promise((r) => waiting.push(r));   // the slot is handed over, so `active` stays
    try { return await job(); }
    finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}

/** Cache key (and ETag) for a file's peaks: changes whenever the file does. (ctime too: a file
 *  replaced by one of the same size with its mtime preserved still gets a new one.) */
function peaksKey(file, st) {
  return crypto.createHash("sha1")
    .update(JSON.stringify(["peaks", FORMAT_VERSION, PEAKS_PER_SEC, file, st.size, st.mtimeMs, st.ctimeMs]))
    .digest("hex");
}

/** Pack {channels, rate, duration, data: Uint8Array[], srcChannels?} into the wire format. */
function encodePeaks({ channels, rate, duration, data, srcChannels }) {
  const n = data.length ? data[0].length : 0;
  const head = Buffer.from(JSON.stringify({ v: FORMAT_VERSION, channels, rate, duration, n, srcChannels }));
  /* Pad the header so the samples start 2-byte aligned (the browser views them as a Uint16Array). */
  const pad = (4 + head.length) % 2;
  const base = 4 + head.length + pad;
  const out = Buffer.alloc(base + channels * n * 2);
  out.writeUInt32LE(head.length + pad, 0);
  head.copy(out, 4);
  if (pad) out[4 + head.length] = 0x20;   // a space: still valid JSON
  for (let ch = 0; ch < channels; ch++)
    for (let i = 0; i < n; i++) out.writeUInt16LE(data[ch][i], base + (ch * n + i) * 2);
  return out;
}

/** Inverse of encodePeaks (used by tests; the browser has its own copy). */
function decodePeaks(buf) {
  const hl = buf.readUInt32LE(0);
  const head = JSON.parse(buf.subarray(4, 4 + hl).toString("utf8"));
  const data = [];
  for (let ch = 0; ch < head.channels; ch++) {
    const u = new Uint16Array(head.n);
    for (let i = 0; i < head.n; i++) u[i] = buf.readUInt16LE(4 + hl + (ch * head.n + i) * 2);
    data.push(u);
  }
  return { ...head, data };
}

/* Told apart by code: a message can hold the file's name, and that can say anything. */
const noAudio = () => Object.assign(new Error("the file has no audio"), { code: "NO_AUDIO" });

/** Decode the file's first audio stream with ffmpeg and reduce it to peaks.
 *  `channels` and `sampleRate` come from ffprobe (probeFile). Streams: memory
 *  stays at a few buckets no matter how long the file is. */
function computePeaks(file, { channels, sampleRate, ffmpeg = "ffmpeg", stallMs = STALL_MS } = {}) {
  return new Promise((resolve, reject) => {
    const ch = Math.max(1, Math.min(16, Math.round(channels) || 2));
    const rate = Math.round(sampleRate) || 48000;
    const per = rate / PEAKS_PER_SEC;   // samples per bucket (per channel)
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-i", file,
      "-map", "0:a:0", "-vn", "-sn", "-dn", "-ac", String(ch), "-ar", String(rate), "-f", "f32le", "-"];
    const proc = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    const buckets = [];       // per channel: number[] of peaks (0–1)
    for (let c = 0; c < ch; c++) buckets.push([]);
    let cur = new Float64Array(ch);   // running max of the open bucket
    let frameIdx = 0;                 // sample frames seen so far
    let nextEdge = per;               // frame index where the open bucket ends
    let carry = Buffer.alloc(0);
    let err = "";
    const stall = setTimeout(() => { reject(new Error("ffmpeg stopped responding")); proc.kill("SIGKILL"); }, stallMs);
    proc.stderr.on("data", (d) => { if (err.length < 4000) err += d; });
    proc.stdout.on("data", (chunk) => {
      stall.refresh();
      const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const frameBytes = 4 * ch;
      const frames = Math.floor(buf.length / frameBytes);
      for (let f = 0; f < frames; f++) {
        const o = f * frameBytes;
        for (let c = 0; c < ch; c++) {
          const a = Math.abs(buf.readFloatLE(o + 4 * c));
          if (a > cur[c]) cur[c] = a;
        }
        frameIdx++;
        if (frameIdx >= nextEdge) {
          for (let c = 0; c < ch; c++) { buckets[c].push(cur[c]); cur[c] = 0; }
          nextEdge += per;
        }
      }
      carry = buf.subarray(frames * frameBytes);
    });
    proc.on("error", (e) => { clearTimeout(stall); reject(e); });
    proc.on("close", (code) => {
      clearTimeout(stall);
      if (code !== 0) {
        reject(/does not contain any stream|matches no streams|Stream map/i.test(err) ? noAudio() : new Error(err.trim().split("\n").pop() || "ffmpeg exited " + code));
        return;
      }
      // Close the last, partial bucket.
      if (frameIdx > 0 && frameIdx < nextEdge && frameIdx > nextEdge - per)
        for (let c = 0; c < ch; c++) buckets[c].push(cur[c]);
      const n = buckets[0].length;
      if (!n) { reject(noAudio()); return; }
      const data = buckets.map((b) => {
        const u = new Uint16Array(n);
        for (let i = 0; i < n; i++) u[i] = Math.round(Math.min(1, b[i]) * 65535);
        return u;
      });
      resolve({ channels: ch, rate: PEAKS_PER_SEC, duration: frameIdx / rate, data });
    });
  });
}

/** Peaks for `file` from the disk cache in `dir`, computing them if missing.
 *  Returns {buf, etag}. Concurrent calls for the same file share one decode.
 *  A file that changes while it is being decoded is decoded again, so peaks are
 *  never stored or sent under another version's key. */
const inflight = new Map();
function createPeaksCache({ dir, probe, ffmpeg = "ffmpeg", maxFiles = MAX_FILES, maxBytes = MAX_BYTES, concurrency = DECODE_CONCURRENCY, stallMs = STALL_MS }) {
  const limit = limiter(concurrency);
  async function get(file) {
    for (let tries = 0; tries < 3; tries++) {
      const r = await getOnce(file);
      if (r) return r;
    }
    throw new Error("the file keeps changing while its waveform is read");
  }
  /** One attempt; null when the file changed under it. */
  async function getOnce(file) {
    const st = await fs.promises.stat(file);
    const key = peaksKey(file, st);
    const etag = `"pk-${key.slice(0, 20)}"`;
    const cached = path.join(dir, key + ".pk");
    try {
      const buf = await fs.promises.readFile(cached);
      fs.promises.utimes(cached, new Date(), new Date()).catch(() => {});   // LRU: hot entries survive pruning
      return { buf, etag };
    } catch { /* compute below */ }
    if (!inflight.has(key)) {
      inflight.set(key, limit(async () => {
        const info = (probe && await probe(file)) || {};
        const r = await computePeaks(file, { channels: info.audioChannels, sampleRate: info.sampleRate, ffmpeg, stallMs });
        if (peaksKey(file, await fs.promises.stat(file)) !== key) return null;
        const buf = encodePeaks({ ...r, srcChannels: info.audioChannels > 0 ? info.audioChannels : undefined });
        await fs.promises.mkdir(dir, { recursive: true });
        const tmp = cached + "." + process.pid + ".tmp";
        await fs.promises.writeFile(tmp, buf);
        await fs.promises.rename(tmp, cached);   // atomic: never a half-written entry
        try { pruneCache(dir, { maxFiles, maxBytes, ext: ".pk" }); } catch {}
        return buf;
      }).finally(() => inflight.delete(key)));
    }
    const buf = await inflight.get(key);
    return buf && { buf, etag };
  }
  /** The ETag a request would get, without reading or computing anything. */
  async function etagFor(file) {
    const st = await fs.promises.stat(file);
    return `"pk-${peaksKey(file, st).slice(0, 20)}"`;
  }
  return { get, etagFor };
}

module.exports = { PEAKS_PER_SEC, computePeaks, encodePeaks, decodePeaks, createPeaksCache, peaksKey };
