/* Stand-in sounds, made in code with the Web Audio API (soundEngine flag; docs/sound.md): what plays until the sound
   files (www/sounds/, listed in manifest.json, made by scripts/sounds/make-sounds.py) have loaded, offline before they
   were ever fetched, and in the single-file build. Every sound here is built from oscillators and generated noise, so
   there is nothing to license. Simpler than the files, but the same family: soft, short, in D major.

   SYNTH[id](ctx, out, t0) schedules one sound into the node out, starting at t0, and returns its length in seconds.
   LOOPS[id](ctx) returns an AudioBuffer to loop for a room sound. Everything is kept soft: short envelopes, low peaks,
   gentle filters, nothing above about 3 kHz held for long. */

/* A seeded random source, so the generated noise is the same every time (and in the tests). */
function rand(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; }; }

function noiseBuffer(ctx, seconds, seed, shape) {
  const n = Math.max(1, Math.floor(ctx.sampleRate * seconds)), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), r = rand(seed);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = r();
    if (shape === "brown") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  /* Fade the ends into each other, so the loop has no click. */
  const f = Math.min(n >> 3, Math.floor(ctx.sampleRate * 0.05));
  for (let i = 0; i < f; i++) { const a = i / f; d[i] = d[i] * a + d[n - f + i] * (1 - a); }
  return buf;
}

/* An envelope on a gain node: up to peak in att seconds, held, then down over rel. */
function env(ctx, t0, peak, att, hold, rel) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + att);
  g.gain.setValueAtTime(peak, t0 + att + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + att + hold + rel);
  return g;
}
function osc(ctx, type, f, t0, t1) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.start(t0); o.stop(t1 + 0.05); return o; }
function filter(ctx, type, f, q = 0.7) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function burst(ctx, out, t0, len, f, q, peak, seed) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, len + 0.05, seed);
  const bp = filter(ctx, "bandpass", f, q), g = env(ctx, t0, peak, 0.005, len * 0.3, len * 0.7);
  s.connect(bp).connect(g).connect(out); s.start(t0); s.stop(t0 + len + 0.05);
}

/* A whine: a thin voice that rises and falls, with a little wobble. */
function whine(ctx, out, t0, len = 0.75, top = 1250, peak = 0.16) {
  const o = osc(ctx, "triangle", 880, t0, t0 + len);
  o.frequency.linearRampToValueAtTime(top, t0 + len * 0.35);
  o.frequency.linearRampToValueAtTime(760, t0 + len);
  const lfo = osc(ctx, "sine", 7, t0, t0 + len), depth = ctx.createGain(); depth.gain.value = 18; lfo.connect(depth).connect(o.frequency);
  const lp = filter(ctx, "lowpass", 2200), g = env(ctx, t0, peak, 0.08, len * 0.5, len * 0.4);
  o.connect(lp).connect(g).connect(out);
  return len;
}

export const SYNTH = {
  whine: (ctx, out, t0) => whine(ctx, out, t0),
  /* Crying: two longer whines, the second higher. */
  cry: (ctx, out, t0) => { whine(ctx, out, t0, 0.9, 1300, 0.15); whine(ctx, out, t0 + 1.05, 1.1, 1450, 0.14); return 2.2; },
  /* A bark: two short, rough bursts. */
  bark: (ctx, out, t0) => {
    [0, 0.26].forEach((d, i) => {
      const t = t0 + d, o = osc(ctx, "sawtooth", 420 - i * 40, t, t + 0.16);
      o.frequency.exponentialRampToValueAtTime(240, t + 0.15);
      const bp = filter(ctx, "bandpass", 700, 1.2), g = env(ctx, t, 0.2, 0.01, 0.04, 0.11);
      o.connect(bp).connect(g).connect(out);
      burst(ctx, out, t, 0.08, 1400, 1, 0.06, 7 + i);
    });
    return 0.5;
  },
  /* A small, high yip. */
  yip: (ctx, out, t0) => {
    const o = osc(ctx, "triangle", 760, t0, t0 + 0.14);
    o.frequency.exponentialRampToValueAtTime(1180, t0 + 0.05); o.frequency.exponentialRampToValueAtTime(820, t0 + 0.13);
    const g = env(ctx, t0, 0.16, 0.01, 0.04, 0.09); o.connect(filter(ctx, "lowpass", 2600)).connect(g).connect(out);
    return 0.16;
  },
  /* A low, quiet rumble. */
  growl: (ctx, out, t0) => {
    const o = osc(ctx, "sawtooth", 95, t0, t0 + 0.9), am = osc(ctx, "sine", 23, t0, t0 + 0.9), d = ctx.createGain(); d.gain.value = 0.5;
    const g = env(ctx, t0, 0.14, 0.1, 0.5, 0.3), lp = filter(ctx, "lowpass", 420);
    am.connect(d).connect(g.gain); o.connect(lp).connect(g).connect(out);
    return 0.9;
  },
  /* A squeaky toy: two quick squeaks. */
  squeak: (ctx, out, t0) => {
    [0, 0.2].forEach((d) => {
      const t = t0 + d, o = osc(ctx, "sine", 1700, t, t + 0.13);
      o.frequency.linearRampToValueAtTime(2500, t + 0.05); o.frequency.linearRampToValueAtTime(1800, t + 0.12);
      const g = env(ctx, t, 0.1, 0.01, 0.06, 0.06); o.connect(g).connect(out);
    });
    return 0.36;
  },
  /* Lapping water: five soft, wet clicks. */
  lap: (ctx, out, t0) => { for (let i = 0; i < 5; i++) burst(ctx, out, t0 + i * 0.17, 0.06, 900 + (i % 2) * 250, 3, 0.09, 31 + i); return 0.9; },
  /* The interface: gentle, short, lower than before. */
  good: (ctx, out, t0) => notes(ctx, out, t0, [[587, 0], [784, 0.08]], "sine", 0.07),
  bad: (ctx, out, t0) => notes(ctx, out, t0, [[262, 0], [233, 0.1]], "sine", 0.07),
  event: (ctx, out, t0) => notes(ctx, out, t0, [[523, 0], [523, 0.15]], "triangle", 0.06),
  tap: (ctx, out, t0) => { burst(ctx, out, t0, 0.02, 2000, 2, 0.05, 3); return 0.03; },
  tab: (ctx, out, t0) => notes(ctx, out, t0, [[880, 0], [1175, 0.045]], "sine", 0.025),
  swipe: (ctx, out, t0) => { burst(ctx, out, t0, 0.16, 1200, 0.8, 0.03, 5); return 0.2; },
  toast: (ctx, out, t0) => notes(ctx, out, t0, [[740, 0]], "sine", 0.05),
  error: (ctx, out, t0) => notes(ctx, out, t0, [[220, 0], [220, 0.13]], "sine", 0.07),
  mark: (ctx, out, t0) => { burst(ctx, out, t0, 0.01, 2600, 1.5, 0.12, 9); burst(ctx, out, t0 + 0.028, 0.01, 2200, 1.5, 0.09, 10); return 0.06; },
  reward: (ctx, out, t0) => notes(ctx, out, t0, [[1175, 0.04], [1480, 0.1]], "triangle", 0.05),
  /* the musical moments: D major, plucked-sounding (triangle with a short ring) */
  pass: (ctx, out, t0) => notes(ctx, out, t0, [[587, 0], [740, 0.12], [880, 0.24]], "triangle", 0.07),
  tryagain: (ctx, out, t0) => notes(ctx, out, t0, [[494, 0], [587, 0.2]], "triangle", 0.06),
  badge: (ctx, out, t0) => notes(ctx, out, t0, [[587, 0], [740, 0.06], [880, 0.12], [1175, 0.18]], "triangle", 0.06),
  level: (ctx, out, t0) => notes(ctx, out, t0, [[440, 0], [587, 0.11], [740, 0.22]], "triangle", 0.07),
  checkin: (ctx, out, t0) => notes(ctx, out, t0, [[740, 0], [880, 0.12]], "triangle", 0.06),
  streak: (ctx, out, t0) => notes(ctx, out, t0, [[587, 0], [740, 0.075], [880, 0.15], [1175, 0.225]], "triangle", 0.05),
  handover: (ctx, out, t0) => notes(ctx, out, t0, [[587, 0.15], [880, 0.29]], "sine", 0.07),
  hello: (ctx, out, t0) => notes(ctx, out, t0, [[294, 0], [370, 0.07], [440, 0.14], [587, 0.21]], "triangle", 0.07),
  stop: (ctx, out, t0) => notes(ctx, out, t0, [[440, 0], [587, 0.15], [740, 0.3]], "triangle", 0.08),
  plate: (ctx, out, t0) => { burst(ctx, out, t0, 0.3, 1500, 0.7, 0.03, 21); notes(ctx, out, t0 + 0.3, [[587, 0], [740, 0.01], [880, 0.02]], "triangle", 0.06); return 0.6; },
  cert: (ctx, out, t0) => notes(ctx, out, t0, [[494, 0], [587, 0.5], [554, 1.0], [659, 1.5], [587, 2.0], [740, 2.0], [880, 2.0]], "triangle", 0.07) + 0.6,
  /* the puppy and the kitten */
  eat: (ctx, out, t0) => { for (let i = 0; i < 3; i++) burst(ctx, out, t0 + 0.4 + i * 0.32, 0.12, 1800, 1, 0.07, 41 + i); return 1.2; },
  door: (ctx, out, t0) => { burst(ctx, out, t0, 0.03, 2000, 1.5, 0.06, 51); burst(ctx, out, t0 + 0.5, 0.08, 400, 1, 0.12, 52); return 0.65; },
  meow: (ctx, out, t0) => { whine(ctx, out, t0, 0.55, 800, 0.12); return 0.6; },
  purr: (ctx, out, t0) => {
    const o = osc(ctx, "sawtooth", 52, t0, t0 + 1.6), am = osc(ctx, "sine", 26, t0, t0 + 1.6), d = ctx.createGain(); d.gain.value = 0.6;
    const g = env(ctx, t0, 0.12, 0.2, 1.0, 0.4), lp = filter(ctx, "lowpass", 380);
    am.connect(d).connect(g.gain); o.connect(lp).connect(g).connect(out);
    return 1.6;
  }
};
function notes(ctx, out, t0, list, type, peak) {
  list.forEach(([f, at]) => { const t = t0 + at, o = osc(ctx, type, f, t, t + 0.16), g = env(ctx, t, peak, 0.015, 0.02, 0.12); o.connect(g).connect(out); });
  return list[list.length - 1][1] + 0.18;
}

/* Room sounds to loop. Each returns { buffer, filter: [type, frequency], gain }. */
export const LOOPS = {
  room: (ctx) => ({ buffer: noiseBuffer(ctx, 4, 11, "brown"), filter: ["lowpass", 260], gain: 0.18 }),
  rain: (ctx) => ({ buffer: noiseBuffer(ctx, 3, 23), filter: ["bandpass", 2400], gain: 0.06 })
};
