/* Seeded randomness for the puppy simulation (spec 3.9). Pure: no Math.random, no clock.
   Two tools:
   - sfc32: a small, fast, well-tested generator with a four-word state, for sequential streams.
   - draw(): a counter-based uniform, hash(seed, stream, a, b). It needs no saved state, so the same
     minute always gives the same number whatever happened before. Streams are separate by name:
     adding a feature to one stream never changes another stream's results.
   Only integer operations, + and * are used, so results are identical on every JavaScript engine. */

export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function fmix(h) {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/* Mixes any number of 32-bit integers (or strings) into one 32-bit hash. */
export function hash32(seed, ...keys) {
  let h = fmix((seed >>> 0) ^ 0x9e3779b9);
  for (const k of keys) {
    const v = typeof k === "string" ? hashString(k) : (k >>> 0);
    h = fmix((h + Math.imul(v ^ 0x7f4a7c15, 0x9e3779b1)) >>> 0);
  }
  return h;
}

export const STREAMS = Object.freeze({
  behaviour: hashString("behaviour"),
  events: hashString("events"),
  weather: hashString("weather"),
  visitors: hashString("visitors"),
  outcomes: hashString("outcomes"),
  profile: hashString("profile"),
  world: hashString("world"),
  plan: hashString("plan")
});

/* Uniform in [0, 1) from (seed, stream, a, b). */
export function draw(seed, stream, a = 0, b = 0) {
  return hash32(seed, stream, a, b) / 4294967296;
}

/* Approximately normal (mean 0, sd 1) from four uniforms (Irwin-Hall), using only + and *. */
export function drawNormal(seed, stream, a = 0, b = 0) {
  const h = hash32(seed, stream, a, b);
  const u1 = hash32(h, 1) / 4294967296, u2 = hash32(h, 2) / 4294967296, u3 = hash32(h, 3) / 4294967296, u4 = hash32(h, 4) / 4294967296;
  return (u1 + u2 + u3 + u4 - 2) * 1.7320508075688772;
}

/* sfc32 (Chris Doty-Humphrey's Small Fast Counting generator). */
export function sfc32(a, b, c, d) {
  let s0 = a >>> 0, s1 = b >>> 0, s2 = c >>> 0, s3 = d >>> 0;
  const next = () => {
    const t = (((s0 + s1) >>> 0) + s3) >>> 0;
    s3 = (s3 + 1) >>> 0;
    s0 = s1 ^ (s1 >>> 9);
    s1 = (s2 + (s2 << 3)) >>> 0;
    s2 = ((s2 << 21) | (s2 >>> 11)) >>> 0;
    s2 = (s2 + t) >>> 0;
    return t / 4294967296;
  };
  return { next, state: () => [s0, s1, s2, s3] };
}

/* A sequential generator for one stream and key, e.g. the weather for day 3. Warmed up 12 steps. */
export function streamRng(seed, stream, ...keys) {
  const h = hash32(seed, stream, ...keys);
  const r = sfc32(h, hash32(h, 1), hash32(h, 2), hash32(h, 3));
  for (let i = 0; i < 12; i++) r.next();
  return r;
}

/* A 32-bit seed from any string, such as a trial id. */
export const seedFrom = (s) => (typeof s === "number" ? s >>> 0 : hashString(String(s)));
