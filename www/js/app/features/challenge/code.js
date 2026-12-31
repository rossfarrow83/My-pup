/* Weekend challenge codes (weekendChallenge flag, docs/weekend-challenge.md). Small and pure: no DOM, no simulation, so
   the link route can read a code before the simulation is fetched.

   A code is six characters from an alphabet without look-alikes (no I, O, 0 or 1), shown as two groups of three
   ("K7P-M3Q"). It is the whole challenge: the same code always plays the same weekend (weekend.js). It holds nothing
   about the person: it is drawn at random on this device, or comes from a link someone shared. */
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

/* What someone typed or a link carried, tidied: capitals, look-alike letters and digits not in the alphabet dropped,
   spaces and dashes removed. "k7p m3q" -> "K7PM3Q". Not checked: see validCode. */
export const tidyCode = (v) => String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
export const validCode = (v) => typeof v === "string" && v.length === CODE_LENGTH && [...v].every((c) => ALPHABET.includes(c));
/* The code from a link or a box, or "" if it is not one. */
export const readCode = (v) => { const c = tidyCode(v); return validCode(c) ? c : ""; };
/* "K7PM3Q" -> "K7P-M3Q", easier to read aloud. */
export const showCode = (c) => (validCode(c) ? c.slice(0, 3) + "-" + c.slice(3) : "");

/* A new code at random: rnd() returns numbers in [0, 1) (crypto where there is one). */
export function newCode(rnd) {
  const pick = rnd || (() => {
    try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; } catch (e) { return Math.random(); }
  });
  let c = "";
  for (let i = 0; i < CODE_LENGTH; i++) c += ALPHABET[Math.floor(pick() * ALPHABET.length) % ALPHABET.length];
  return c;
}
