// Procedural sound bank: every ambience, effect and cue is synthesized here (no third-party samples).
// Pure functions: (sampleRate) -> Float32Array mono. Deterministic (seeded PRNG).

export type Synth = (sr: number) => Float32Array;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const buf = (sr: number, sec: number) => new Float32Array(Math.max(1, Math.round(sr * sec)));

/** One-pole low-pass in place. */
function lowpass(x: Float32Array, sr: number, hz: number): Float32Array {
  const a = Math.exp((-TAU * hz) / sr);
  let y = 0;
  for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i]! + a * y; x[i] = y; }
  return x;
}
function highpass(x: Float32Array, sr: number, hz: number): Float32Array {
  const lp = lowpass(Float32Array.from(x), sr, hz);
  for (let i = 0; i < x.length; i++) x[i] = x[i]! - lp[i]!;
  return x;
}
function noise(n: Float32Array, r: () => number): Float32Array {
  for (let i = 0; i < n.length; i++) n[i] = r() * 2 - 1;
  return n;
}
function normalize(x: Float32Array, peak = 0.8): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] = (x[i]! / m) * peak;
  return x;
}
/** Short fades so loops and one-shots never click. */
function fadeEdges(x: Float32Array, sr: number, sec = 0.02): Float32Array {
  const n = Math.min(Math.floor(sr * sec), Math.floor(x.length / 2));
  for (let i = 0; i < n; i++) { const g = i / n; x[i] = x[i]! * g; x[x.length - 1 - i] = x[x.length - 1 - i]! * g; }
  return x;
}
/** Adds a decaying burst of filtered noise at time t. */
function thump(x: Float32Array, sr: number, t: number, r: () => number, lpHz: number, decay: number, amp: number): void {
  const start = Math.floor(t * sr);
  const len = Math.floor(sr * decay * 6);
  const b = lowpass(noise(new Float32Array(len), r), sr, lpHz);
  for (let i = 0; i < len && start + i < x.length; i++) x[start + i] = x[start + i]! + b[i]! * amp * Math.exp(-i / (sr * decay));
}
function tone(x: Float32Array, sr: number, t: number, f0: number, f1: number, dur: number, amp: number, decay = dur / 3): void {
  const start = Math.floor(t * sr);
  const len = Math.floor(dur * sr);
  let ph = 0;
  for (let i = 0; i < len && start + i < x.length; i++) {
    const f = f0 + (f1 - f0) * (i / len);
    ph += (TAU * f) / sr;
    const env = Math.min(1, i / (sr * 0.004)) * Math.exp(-i / (sr * decay));
    x[start + i] = x[start + i]! + Math.sin(ph) * amp * env;
  }
}
/** Babble: band-passed noise with syllable-rate amplitude modulation. Sounds like a voice behind a wall. */
function babble(sec: number, seed: number, lo: number, hi: number, rate: number, density: number): Synth {
  return (sr) => {
    const r = rng(seed);
    const x = highpass(lowpass(noise(buf(sr, sec), r), sr, hi), sr, lo);
    let env = 0;
    let target = 0;
    const step = Math.floor(sr / rate);
    for (let i = 0; i < x.length; i++) {
      if (i % step === 0) target = r() < density ? 0.4 + r() * 0.6 : 0;
      env += (target - env) * 0.002;
      x[i] = x[i]! * env;
    }
    return fadeEdges(normalize(x, 0.6), sr, 0.2);
  };
}
function breath(sec: number, seed: number, rateHz: number, lpHz: number): Synth {
  return (sr) => {
    const r = rng(seed);
    const x = highpass(lowpass(noise(buf(sr, sec), r), sr, lpHz), sr, 120);
    for (let i = 0; i < x.length; i++) {
      const p = Math.sin((Math.PI * i * rateHz) / sr);
      x[i] = x[i]! * p * p;
    }
    return fadeEdges(normalize(x, 0.7), sr, 0.1);
  };
}
function hum(sec: number, base: number, harmonics: number[], noiseAmt: number, seed: number): Synth {
  return (sr) => {
    const r = rng(seed);
    const x = buf(sr, sec);
    for (let i = 0; i < x.length; i++) {
      let v = 0;
      harmonics.forEach((a, k) => { v += a * Math.sin((TAU * base * (k + 1) * i) / sr); });
      x[i] = v + (r() * 2 - 1) * noiseAmt;
    }
    return normalize(x, 0.5);
  };
}

export const SOUNDS: Record<string, Synth> = {
  'sfx/drip': (sr) => {
    const x = buf(sr, 4.2);
    [0.3, 1.6, 2.4, 3.7].forEach((t, i) => tone(x, sr, t, 1400 - i * 60, 500, 0.06, 0.8, 0.02));
    return fadeEdges(x, sr);
  },
  'sfx/tv_murmur': babble(8, 11, 200, 2400, 5, 0.75),
  'sfx/speaker_voice': babble(6, 23, 400, 3200, 4, 0.6),
  'sfx/voice_calling': babble(7, 37, 250, 1800, 2.5, 0.5),
  'amb/stairwell_breath': breath(8, 41, 0.25, 500),
  'sfx/slow_breath': breath(8, 43, 0.25, 900),
  'sfx/heavy_breath': breath(6, 47, 0.33, 700),
  'amb/tower_hum': hum(4, 50, [0.5, 0.3, 0.12, 0.05], 0.01, 53),
  'sfx/elevator_hum': hum(4, 60, [0.3, 0.5, 0.15, 0.1, 0.05], 0.02, 59),
  'sfx/light_buzz': hum(2, 120, [0.4, 0.2, 0.3, 0.1, 0.15, 0.05], 0.05, 61),
  'sfx/footsteps_walk': (sr) => {
    const r = rng(67);
    const x = buf(sr, 4.4);
    for (let t = 0.2; t < 4.2; t += 0.55) thump(x, sr, t + r() * 0.04, r, 300, 0.03, 0.9);
    return fadeEdges(normalize(x), sr);
  },
  'sfx/footsteps_stop': (sr) => {
    const r = rng(71);
    const x = buf(sr, 7);
    for (let k = 0; k < 4; k++) thump(x, sr, 0.3 + k * 0.6, r, 280, 0.03, 0.9);
    return fadeEdges(normalize(x), sr);
  },
  'sfx/knock_inside': (sr) => {
    const r = rng(73);
    const x = buf(sr, 5);
    [0.5, 0.85, 1.2].forEach((t) => thump(x, sr, t, r, 450, 0.02, 1));
    return fadeEdges(normalize(x), sr);
  },
  'sfx/door_slam_far': (sr) => {
    const r = rng(79);
    const x = buf(sr, 6);
    thump(x, sr, 0.5, r, 200, 0.12, 1);
    return fadeEdges(normalize(x, 0.9), sr);
  },
  'sfx/door_ajar_draft': (sr) => {
    const r = rng(83);
    const x = lowpass(noise(buf(sr, 8), r), sr, 400);
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * (0.5 + 0.5 * Math.sin((TAU * 0.11 * i) / sr));
    return fadeEdges(normalize(x, 0.5), sr, 0.3);
  },
  'sfx/door_rattle': (sr) => {
    const r = rng(89);
    const x = buf(sr, 6);
    for (let t = 0.2; t < 5.5; t += 0.07 + r() * 0.5) thump(x, sr, t, r, 1800, 0.006, 0.6 + r() * 0.4);
    return fadeEdges(normalize(x, 0.6), sr);
  },
  'sfx/chime': (sr) => {
    const x = buf(sr, 3);
    tone(x, sr, 0.05, 880, 880, 2.5, 0.6, 0.6);
    tone(x, sr, 0.45, 660, 660, 2.5, 0.6, 0.7);
    return fadeEdges(x, sr);
  },
  'sfx/chime_loop': (sr) => {
    const x = buf(sr, 3);
    tone(x, sr, 0.05, 880, 880, 2.5, 0.5, 0.5);
    tone(x, sr, 0.45, 660, 660, 2.4, 0.5, 0.6);
    return fadeEdges(x, sr);
  },
  'sfx/shuffle_behind': (sr) => {
    const r = rng(97);
    const x = buf(sr, 6);
    for (let t = 0.3; t < 5.5; t += 0.4 + r() * 1.2) thump(x, sr, t, r, 900, 0.05, 0.5);
    return fadeEdges(normalize(x, 0.5), sr);
  },
  'sfx/door_creak': (sr) => {
    const r = rng(101);
    const x = buf(sr, 3);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      const f = 180 + 170 * p + 25 * Math.sin(TAU * 7 * p) + (r() - 0.5) * 40;
      ph += (TAU * f) / sr;
      const saw = (ph / TAU) % 1;
      x[i] = (saw * 2 - 1) * Math.sin(Math.PI * p) * (0.6 + 0.4 * r());
    }
    return fadeEdges(normalize(lowpass(x, sr, 2500), 0.6), sr);
  },
  'amb/rain_street': (sr) => {
    const r = rng(103);
    const x = lowpass(noise(buf(sr, 12), r), sr, 3000);
    for (let i = 0; i < x.length; i++) {
      if (r() < 0.0006) x[i] = x[i]! + (r() - 0.5) * 3;
      const car = Math.exp(-(((i / sr - 7) / 1.6) ** 2));
      x[i] = x[i]! * (0.5 + 0.6 * car);
    }
    return fadeEdges(normalize(x, 0.6), sr, 0.5);
  },
  // Loading state (Req 4.2): radio static.
  'ui/static': (sr) => {
    const r = rng(107);
    const x = highpass(noise(buf(sr, 3), r), sr, 900);
    for (let i = 0; i < x.length; i++) if (r() < 0.002) x[i] = x[i]! * 4;
    return fadeEdges(normalize(x, 0.35), sr, 0.1);
  },
  // Cues (Req 13.2).
  'cue/bump': (sr) => { const x = buf(sr, 0.4); tone(x, sr, 0, 90, 60, 0.35, 0.9, 0.08); return x; },
  'cue/turn': (sr) => { const r = rng(109); const x = buf(sr, 0.25); thump(x, sr, 0, r, 2500, 0.03, 0.5); return normalize(x, 0.4); },
  'cue/gesture_ok': (sr) => { const x = buf(sr, 0.12); tone(x, sr, 0, 1200, 1200, 0.1, 0.4, 0.03); return x; },
  'cue/gesture_fail': (sr) => { const x = buf(sr, 0.4); tone(x, sr, 0, 300, 300, 0.15, 0.5, 0.05); tone(x, sr, 0.18, 220, 220, 0.18, 0.5, 0.06); return x; },
  'cue/mic_on': (sr) => { const x = buf(sr, 0.3); tone(x, sr, 0, 660, 660, 0.1, 0.4, 0.04); tone(x, sr, 0.12, 990, 990, 0.12, 0.4, 0.05); return x; },
  'cue/mic_off': (sr) => { const x = buf(sr, 0.3); tone(x, sr, 0, 990, 990, 0.1, 0.4, 0.04); tone(x, sr, 0.12, 660, 660, 0.12, 0.4, 0.05); return x; },
  // ---- 94.7 Mirror Maze ----
  'sfx/music_box': (sr) => {
    // A slow waltz on a music box: 3/4, tines are short decaying sines with a bright partial.
    const x = buf(sr, 9);
    const notes = [659, 784, 880, 784, 659, 587, 523, 587, 659, 523, 494, 523];
    notes.forEach((f, i) => { const t = 0.2 + i * 0.7; tone(x, sr, t, f, f, 1.2, 0.5, 0.35); tone(x, sr, t, f * 3.01, f * 3.01, 0.5, 0.12, 0.08); });
    return fadeEdges(normalize(x, 0.6), sr, 0.3);
  },
  'sfx/carousel_bells': (sr) => {
    // Exactly four bell strikes per 8 s loop (the Maze lock counts them). The source itself orbits.
    const x = buf(sr, 8);
    [0.3, 2.3, 4.3, 6.3].forEach((t) => { tone(x, sr, t, 1320, 1318, 1.6, 0.5, 0.45); tone(x, sr, t, 3510, 3500, 0.9, 0.18, 0.2); tone(x, sr, t, 2190, 2188, 1.2, 0.22, 0.3); });
    return fadeEdges(normalize(x, 0.7), sr, 0.05);
  },
  'sfx/mirror_whisper': babble(7, 131, 900, 4500, 6, 0.55),
  'amb/fair_wind': (sr) => {
    const r = rng(137);
    const x = lowpass(noise(buf(sr, 12), r), sr, 500);
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * (0.45 + 0.35 * Math.sin((TAU * 0.07 * i) / sr) + 0.2 * Math.sin((TAU * 0.19 * i) / sr));
    return fadeEdges(normalize(x, 0.5), sr, 0.6);
  },
  'sfx/gate_chain': (sr) => {
    const r = rng(139);
    const x = buf(sr, 6);
    for (let t = 0.3; t < 5.6; t += 0.25 + r() * 0.9) { for (let k = 0; k < 3; k++) tone(x, sr, t + k * 0.03, 2400 + r() * 1800, 2000, 0.12, 0.25, 0.03); }
    return fadeEdges(normalize(x, 0.5), sr);
  },
  // ---- 101.1 The Booth ----
  'sfx/phone_ring': (sr) => {
    const x = buf(sr, 6);
    for (const t0 of [0.2, 3.2]) for (let k = 0; k < 40; k++) { const t = t0 + k * 0.05; tone(x, sr, t, 440, 440, 0.05, 0.35, 0.05); tone(x, sr, t, 480, 480, 0.05, 0.35, 0.05); }
    return fadeEdges(normalize(x, 0.6), sr);
  },
  'sfx/phone_line': (sr) => {
    const r = rng(149);
    const x = highpass(lowpass(noise(buf(sr, 5), r), sr, 3400), sr, 300);
    return fadeEdges(normalize(x, 0.25), sr, 0.2);
  },
  'sfx/on_air_hum': hum(4, 60, [0.2, 0.45, 0.1, 0.25, 0.05], 0.015, 151),
  'sfx/tape_reels': (sr) => {
    const r = rng(157);
    const x = buf(sr, 6);
    for (let t = 0.05; t < 5.9; t += 0.6) thump(x, sr, t, r, 1500, 0.01, 0.4);
    const h = hum(6, 110, [0.15, 0.05], 0.03, 163)(sr);
    for (let i = 0; i < x.length && i < h.length; i++) x[i] = x[i]! + h[i]! * 0.6;
    return fadeEdges(normalize(x, 0.5), sr, 0.1);
  },
  'sfx/heartbeat': (sr) => {
    const r = rng(167);
    const x = buf(sr, 4.8);
    for (let t = 0.2; t < 4.6; t += 0.8) { thump(x, sr, t, r, 120, 0.04, 1); thump(x, sr, t + 0.22, r, 110, 0.05, 0.7); }
    return fadeEdges(normalize(x, 0.7), sr);
  },
  'amb/station_room': hum(6, 50, [0.08, 0.04, 0.02], 0.02, 173),
  'amb/dawn_birds': (sr) => {
    const r = rng(179);
    const x = lowpass(noise(buf(sr, 10), r), sr, 300);
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * 0.15;
    for (let t = 0.4; t < 9.5; t += 0.5 + r() * 1.4) { const f = 2600 + r() * 1800; for (let k = 0; k < 3; k++) tone(x, sr, t + k * 0.09, f, f * (1.1 + r() * 0.3), 0.08, 0.35, 0.04); }
    return fadeEdges(normalize(x, 0.6), sr, 0.5);
  },
  // ---- shared cues ----
  'cue/echo_open': (sr) => {
    // A footstep followed by a long, distant tail: there is open space ahead.
    const r = rng(181);
    const x = buf(sr, 1.6);
    thump(x, sr, 0, r, 600, 0.02, 0.9);
    for (let k = 1; k <= 7; k++) thump(x, sr, 0.09 * k + r() * 0.02, r, 900, 0.03, 0.55 * Math.pow(0.72, k));
    return normalize(x, 0.5);
  },
  'cue/echo_wall': (sr) => { const r = rng(191); const x = buf(sr, 0.3); thump(x, sr, 0, r, 350, 0.012, 1); return normalize(x, 0.5); },
  'cue/unlock': (sr) => { const x = buf(sr, 0.6); tone(x, sr, 0, 1046, 1046, 0.12, 0.45, 0.05); tone(x, sr, 0.18, 1568, 1568, 0.25, 0.45, 0.08); return x; },
  'cue/locked': (sr) => { const x = buf(sr, 0.5); tone(x, sr, 0, 140, 135, 0.45, 0.6, 0.2); return x; },
};

/** Impulse response for a world's reverb: decaying stereo noise with early reflections. */
export function impulseResponse(sr: number, ref: string): [Float32Array, Float32Array] {
  const spec: Record<string, { sec: number; lp: number; seed: number }> = {
    'ir/stairwell': { sec: 3.2, lp: 4000, seed: 211 },
    'ir/maze': { sec: 1.8, lp: 6000, seed: 223 }, // glass: bright, fluttery
    'ir/booth': { sec: 0.35, lp: 3500, seed: 233 }, // a treated radio booth: almost dry
    'ir/cemetery': { sec: 4.5, lp: 1800, seed: 227 },
  };
  const s = spec[ref] ?? { sec: 2, lp: 3000, seed: 229 };
  const out: [Float32Array, Float32Array] = [buf(sr, s.sec), buf(sr, s.sec)];
  out.forEach((ch, c) => {
    const r = rng(s.seed + c);
    noise(ch, r);
    lowpass(ch, sr, s.lp);
    for (let i = 0; i < ch.length; i++) ch[i] = ch[i]! * Math.pow(1 - i / ch.length, 3) * 0.6;
    for (let k = 1; k <= 6; k++) { const at = Math.floor(sr * (0.011 * k + r() * 0.008)); if (at < ch.length) ch[at] = ch[at]! + 0.5 / k; }
  });
  return out;
}

export function hasSound(ref: string): boolean {
  return ref in SOUNDS;
}
