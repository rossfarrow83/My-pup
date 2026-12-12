/* The learner's puppy as the rig draws it: size from the breed (S, M, L), ears and colour from the look chosen in the
   first run (or the breed's own), the coat pattern, the collar and bandana, and the breed's energy (only the tempo of
   the animation). Breed changes nothing else: no breed is drawn or animated as more nervous, naughty or fierce.

   Coat patterns: solid, twoTone (white chest, blaze, socks and tail tip), merle (patches), brindle (stripes), spots.
   "auto" (the default) is solid, or two-tone for a look with a white patch (Black and white, folded ears). The
   learner can pick another in Me (features/pupanim/index.js), kept in S.pup.coatPattern. */

export const PATTERN_IDS = ["auto", "solid", "twoTone", "merle", "brindle", "spots"];

const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || "")); const x = parseInt(m ? m[1] : "C9A26B", 16); return [x >> 16, (x >> 8) & 255, x & 255]; };
const toHex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const mix = (a, b, k) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };
export const lum = (h) => { const [r, g, b] = hex(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

const CREAM = "#F5EFE6", INK = "#1B1B1B";

/* The colours for each paint role, from the base coat colour and the pattern. */
export function coatColours(base, pattern) {
  const dark = lum(base) < 0.12;
  const c = { pattern, coat: base, pat: "", mark: CREAM, marks: false, light: mix(base, "#FFFFFF", dark ? 0.25 : 0.5), ink: INK };
  if (pattern === "twoTone") c.marks = true;
  if (pattern === "merle") { c.coat = mix(base, dark ? "#B4BEC8" : "#FFFFFF", dark ? 0.62 : 0.42); c.pat = mix(base, "#000000", dark ? 0.1 : 0.32); c.marks = true; c.light = mix(c.coat, "#FFFFFF", 0.45); }
  if (pattern === "brindle") { c.coat = dark ? mix(base, "#A07850", 0.55) : base; c.pat = mix(dark ? base : c.coat, "#000000", dark ? 0.15 : 0.5); c.light = mix(c.coat, "#FFFFFF", 0.45); }
  if (pattern === "spots") { c.coat = "#F4EEE6"; c.pat = lum(base) > 0.35 ? mix(base, "#000000", 0.35) : base; c.light = "#FBF8F3"; }
  return c;
}

/* b: the puppy as features/puppy/growth.js pupDog() gives it (breed fields, the chosen look's coat, ear and patch, the
   collar and bandana colours); chosen: the coat pattern picked in Me. */
export function rigLook(b, chosen) {
  b = b || {};
  const size = { S: "S", M: "M", L: "L", XL: "L" }[b.size] || "M";
  const pattern = PATTERN_IDS.includes(chosen) && chosen !== "auto" ? chosen : b.patch ? "twoTone" : "solid";
  const energy = b.ex >= 4 ? "high" : b.ex <= 2 ? "low" : "mid";
  return { size, ear: ["drop", "rose", "bat"].includes(b.ear) ? b.ear : "drop", coat: coatColours(b.coat || "#C9A26B", pattern), collar: b.collar || "", bandana: b.bandana || "", energy };
}
