#!/usr/bin/env node
/* Makes the starter sound effects in library/sfx/starter/ from nothing but arithmetic: filtered noise, swept
   tones, envelopes. No recordings, so they carry no one else's licence (they ship under the repo's MIT licence).
   Deterministic (seeded noise): the same run makes the same files.

     node scripts/make-sfx.js            → library/sfx/starter/*.mp3 (needs ffmpeg on PATH)
     node scripts/make-sfx.js --wav      → .wav instead, no ffmpeg needed

   Every sound has its DC removed and is normalized so it peaks at −1 dBFS as decoded from the mp3 (never over, and at most about
   0.5 dB under: mp3 moves the peak in steps), with 4 ms fades (applied before the peak is measured) so nothing clicks at its edges. */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const SR = 48000;
const OUT = path.join(__dirname, "..", "library", "sfx", "starter");
const WAV = process.argv.includes("--wav");

/* ── building blocks ── */
function rng(seed) {   // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const buf = (sec) => new Float32Array(Math.round(sec * SR));
const lerp = (a, b, u) => a + (b - a) * u;
const expLerp = (a, b, u) => a * Math.pow(b / a, u);
function noise(sec, seed = 1) { const r = rng(seed), b = buf(sec); for (let i = 0; i < b.length; i++) b[i] = r() * 2 - 1; return b; }
/** RBJ biquad, with a frequency (and Q) that may change per sample: f(u) with u = 0…1 through the buffer. */
function biquad(x, type, f, q = 0.7) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i / x.length, fr = Math.min(SR * 0.45, typeof f === "function" ? f(u) : f), Q = typeof q === "function" ? q(u) : q;
    const w = 2 * Math.PI * fr / SR, a = Math.sin(w) / (2 * Q), c = Math.cos(w);
    let b0, b1, b2;
    if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
    else { b0 = a; b1 = 0; b2 = -a; }   // band-pass
    const a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
/** A tone whose frequency follows f(u); wave: sine | square | saw | tri. */
function tone(sec, f, wave = "sine") {
  const b = buf(sec); let ph = 0;
  for (let i = 0; i < b.length; i++) {
    ph += 2 * Math.PI * (typeof f === "function" ? f(i / b.length) : f) / SR;
    const p = (ph / (2 * Math.PI)) % 1;
    b[i] = wave === "square" ? (p < 0.5 ? 1 : -1) : wave === "saw" ? 2 * p - 1 : wave === "tri" ? 1 - 4 * Math.abs(p - 0.5) : Math.sin(ph);
  }
  return b;
}
/** Multiply by an envelope env(u), u = 0…1. */
function env(x, e) { for (let i = 0; i < x.length; i++) x[i] *= e(i / x.length); return x; }
const adsr = (a, d) => (u) => (u < a ? u / a : Math.exp(-(u - a) / d));        // attack fraction, decay constant
const bell = (peak, w = 2) => (u) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, Math.log(0.5) / Math.log(peak)))), w);
function mix(...parts) {   // [buffer, gain, offsetSec]
  const len = Math.max(...parts.map(([b, , o = 0]) => b.length + Math.round(o * SR)));
  const y = new Float32Array(len);
  for (const [b, g = 1, o = 0] of parts) { const off = Math.round(o * SR); for (let i = 0; i < b.length; i++) y[i + off] += b[i] * g; }
  return y;
}
function echo(x, delay, fb, n = 6) {   // a short feedback echo, for tails
  const d = Math.round(delay * SR), y = new Float32Array(x.length + d * n);
  y.set(x); for (let i = d; i < y.length; i++) y[i] += y[i - d] * fb;
  return y;
}
function crush(x, bits, hold) { const q = Math.pow(2, bits - 1); let v = 0; for (let i = 0; i < x.length; i++) { if (i % hold === 0) v = Math.round(x[i] * q) / q; x[i] = v; } return x; }
/** Mono → stereo with a pan that may move: p(u) in −1…1 (equal power). */
function pan(x, p) {
  const L = new Float32Array(x.length), R = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const a = (((typeof p === "function" ? p(i / x.length) : p) + 1) / 4) * Math.PI; L[i] = x[i] * Math.cos(a); R[i] = x[i] * Math.sin(a); }
  return [L, R];
}
function finish(ch, target = -1) {
  const chans = Array.isArray(ch) ? ch : [ch];
  for (const c of chans) {   // DC blocker (one pole, ~5 Hz): bit-crushed squares and thumps leave an offset
    let px = 0, py = 0; const R = 1 - 2 * Math.PI * 5 / SR;
    for (let i = 0; i < c.length; i++) { const v = c[i] - px + R * py; px = c[i]; py = v; c[i] = v; }
  }
  // fade the edges first, then measure: a short transient the fade shrinks must not be normalized as if it survived
  const fade = Math.round(0.004 * SR);
  for (const c of chans) for (let i = 0; i < c.length; i++) c[i] *= Math.min(1, i / fade, (c.length - 1 - i) / fade);
  let peak = 0; for (const c of chans) for (const v of c) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? Math.pow(10, target / 20) / peak : 1;
  for (const c of chans) for (let i = 0; i < c.length; i++) c[i] *= g;
  return chans;
}
function wav(chans) {
  const n = chans[0].length, ch = chans.length, b = Buffer.alloc(44 + n * ch * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * ch * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * ch * 2, 28);
  b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chans[c][i] * 32767))), 44 + (i * ch + c) * 2);
  return b;
}

/* ── the sounds ── */
const whoosh = (sec, f0, f1, seed, q = 2.5) => pan(env(biquad(noise(sec, seed), "bp", (u) => expLerp(f0, f1, bell(0.5, 1)(u) * 0.999 + 0.001), q), bell(0.55, 2)), (u) => lerp(-0.7, 0.7, u));
const impact = (sec, f0, f1, nz, seed) => mix(
  [env(tone(sec, (u) => expLerp(f0, f1, Math.min(1, u * 3))), adsr(0.004, 0.18)), 1],
  [env(biquad(noise(0.25, seed), "lp", 3000), adsr(0.002, 0.12)), nz]);
const pop = (f, seed) => mix([env(tone(0.16, (u) => expLerp(f * 1.8, f, Math.min(1, u * 4))), adsr(0.01, 0.12)), 1],
  [env(biquad(noise(0.02, seed), "hp", 2000), adsr(0.05, 0.3)), 0.4]);
/* A click: a burst of band-passed noise over a short body tone, long enough (≥ 60 ms with its tail) for mp3 to keep it. */
const click = (f, seed, sec = 0.03) => mix([env(biquad(noise(sec + 0.04, seed), "bp", f, 4), adsr(0.01, 0.08)), 1],
  [env(tone(sec + 0.04, f / 6), adsr(0.01, 0.1)), 0.25]);
const bellTone = (f, sec) => mix(...[[1, 1], [2.76, 0.35], [5.4, 0.18], [8.9, 0.08]].map(([m, g]) => [env(tone(sec, f * m), adsr(0.002, 0.25 / m)), g]));
const lub = (seed) => env(biquad(mix([tone(0.14, (u) => expLerp(70, 40, u)), 1], [noise(0.14, seed), 0.15]), "lp", 160), adsr(0.06, 0.35));

const SOUNDS = {
  "whoosh-short": () => whoosh(0.45, 300, 3500, 11),
  "whoosh-long": () => whoosh(1.2, 200, 2500, 12, 2),
  "whoosh-low": () => whoosh(0.8, 120, 900, 13, 1.6),
  "whoosh-high": () => whoosh(0.5, 900, 7000, 14, 3),
  "whoosh-double": () => { const a = whoosh(0.35, 300, 3000, 15), b = whoosh(0.35, 400, 4000, 16); return [mix([a[0], 1], [b[1], 0.9, 0.22]), mix([a[1], 1], [b[0], 0.9, 0.22])]; },
  "swoosh-fast": () => whoosh(0.25, 800, 6000, 17, 3.5),
  "swoosh-airy": () => pan(env(biquad(noise(0.6, 18), "hp", (u) => expLerp(400, 4000, u)), bell(0.4, 1.5)), (u) => lerp(0.6, -0.6, u)),
  "impact-boom": () => echo(impact(1.6, 120, 38, 0.6, 21), 0.11, 0.25, 4),
  "impact-punch": () => impact(0.35, 180, 60, 0.9, 22),
  "impact-thud": () => biquad(impact(0.5, 90, 45, 0.3, 23), "lp", 400),
  "impact-hit": () => echo(mix([impact(0.9, 150, 42, 0.7, 24), 1], [env(biquad(noise(0.5, 25), "bp", 1800, 1.2), adsr(0.003, 0.1)), 0.5]), 0.07, 0.3, 5),
  "riser-short": () => mix([env(tone(1.6, (u) => expLerp(200, 1600, u), "saw"), (u) => u * u), 0.35], [env(biquad(noise(1.6, 31), "bp", (u) => expLerp(400, 6000, u), 1.5), (u) => u * u), 0.8]),
  "riser-long": () => mix([env(tone(3.5, (u) => expLerp(120, 1400, u), "saw"), (u) => Math.pow(u, 2.5)), 0.3], [env(biquad(noise(3.5, 32), "bp", (u) => expLerp(300, 7000, u), 1.2), (u) => Math.pow(u, 2.2)), 0.9]),
  "riser-tension": () => mix([env(tone(2.5, (u) => expLerp(220, 880, u), "tri"), (u) => u), 0.5], [env(tone(2.5, (u) => expLerp(233, 932, u), "tri"), (u) => u), 0.5]),
  "downlifter": () => mix([env(tone(2, (u) => expLerp(1400, 90, u), "saw"), (u) => Math.pow(1 - u, 1.5)), 0.3], [env(biquad(noise(2, 41), "bp", (u) => expLerp(6000, 300, u), 1.2), (u) => Math.pow(1 - u, 1.4)), 0.9]),
  "downlifter-boom": () => mix([env(biquad(noise(1.2, 42), "bp", (u) => expLerp(5000, 200, u), 1.2), (u) => 1 - u), 0.8], [impact(1.4, 110, 38, 0.4, 43), 1, 1.1]),
  "pop-low": () => pop(260, 51),
  "pop-mid": () => pop(480, 52),
  "pop-high": () => pop(820, 53),
  "click-soft": () => click(2200, 61, 0.025),
  "click-tick": () => click(5200, 62, 0.012),
  "click-button": () => mix([click(1800, 63, 0.03), 1], [click(1200, 64, 0.03), 0.7, 0.07]),
  "ding": () => bellTone(1320, 1.4),
  "chime-two-tone": () => mix([bellTone(988, 1.2), 1], [bellTone(1319, 1.4), 1, 0.16]),
  "camera-shutter": () => mix([click(3000, 71, 0.04), 1], [env(biquad(noise(0.05, 72), "bp", 1500, 1.5), adsr(0.05, 0.2)), 0.7, 0.07]),
  "typewriter": () => mix(...[0, 0.13, 0.24, 0.4, 0.49, 0.62].map((o, i) => [mix([click(2600 + i * 120, 80 + i, 0.03), 1], [env(tone(0.05, 140), adsr(0.02, 0.2)), 0.5]), 1, o])),
  "glitch-short": () => crush(env(mix([tone(0.4, (u) => (Math.floor(u * 9) % 3 + 1) * 220, "square"), 0.6], [noise(0.4, 91), 0.5]), (u) => (Math.floor(u * 14) % 2 ? 1 : 0.15)), 4, 6),
  "glitch-stutter": () => crush(env(mix([tone(0.7, (u) => [330, 990, 165, 660][Math.floor(u * 11) % 4], "square"), 0.6], [noise(0.7, 92), 0.4]), (u) => (Math.floor(u * 22) % 3 ? 1 : 0)), 3, 9),
  "swipe": () => pan(env(biquad(noise(0.22, 93), "hp", (u) => expLerp(1200, 5000, u)), bell(0.35, 1)), (u) => lerp(-0.5, 0.5, u)),
  "heartbeat": () => mix([lub(101), 1], [lub(102), 0.7, 0.28], [lub(103), 1, 0.9], [lub(104), 0.7, 1.18]),
};

/* ── write them ── */
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fablecut-sfx-"));
let total = 0;
/** The highest sample of an encoded file, in dBFS, as ffmpeg decodes it. */
function decodedPeak(file) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  let pk = 0; for (const v of x) pk = Math.max(pk, Math.abs(v));
  return 20 * Math.log10(pk || 1e-9);
}
for (const [name, make] of Object.entries(SOUNDS)) {
  const sound = make();
  if (WAV) { const data = wav(finish(sound)); fs.writeFileSync(path.join(OUT, name + ".wav"), data); total += data.length; continue; }
  const src = path.join(tmp, name + ".wav"), dst = path.join(OUT, name + ".mp3");
  /* The decoded peak moves in steps of up to ~0.9 dB for a 0.5 dB change in the source (mp3 quantization), so
     search: bisect the source target between one that decodes over −1 dBFS and one that decodes under it, and keep
     the loudest that does not go over. */
  const encode = (target) => {
    const copy = (Array.isArray(sound) ? sound : [sound]).map((c) => Float32Array.from(c));
    fs.writeFileSync(src, wav(finish(copy, target)));
    // no metadata (-map_metadata -1, -id3v2_version 0): the same run writes the same bytes
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", src, "-map_metadata", "-1", "-id3v2_version", "0",
      "-codec:a", "libmp3lame", "-q:a", "5", "-ar", "44100", dst]);
    return decodedPeak(dst) + 1;   // dB over (+) or under (−) −1 dBFS
  };
  let hi = null, lo = null, best = null, target = -1;   // hi: a source target that decodes over; lo: one that decodes under
  for (let pass = 0; pass < 10; pass++) {
    const over = encode(target);
    if (over <= 0.05) { if (!best || over > best.over) best = { target, over }; lo = target; if (over >= -0.4) break; }
    else hi = target;
    target = hi != null && lo != null ? (hi + lo) / 2 : target - (over + (over > 0 ? 0.1 : 0));
  }
  if (!best) throw new Error(name + ": no source level decodes at −1 dBFS or under");
  encode(best.target);   // leave the best file on disk
  total += fs.statSync(dst).size;
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${Object.keys(SOUNDS).length} sounds → ${path.relative(process.cwd(), OUT)} (${(total / 1024).toFixed(0)} KB)`);
