/* Which art the animated puppy draws. The rig only ever reads ART, so new art from an illustrator is one new file in
   art/ with the same shape as art/standin.js (docs/puppy-art-spec.md), set with useArt(). ART is a live binding, so
   every puppy built after the call uses the new art.

   The stand-in (art/standin.js) is fetched only when it is needed: when nothing else has given the rig its art. With
   the art2 flag on (the shipped default) the redrawn puppy (features/art2/puppy.js) calls useArt() as it loads, and
   the stand-in is never downloaded; with art2 off (or if its art never arrives) pupanim/index.js asks for it with
   loadStandin(). whenArt(fn) runs fn once there is art (at once if there is). */
export let ART = null;
const waiting = [];
export function useArt(a) {
  if (!a) return;
  ART = a;
  for (const fn of waiting.splice(0)) fn(ART);
}
export function whenArt(fn) { if (ART) fn(ART); else waiting.push(fn); }

let standin = null;
/* Fetches the stand-in once and uses it if there is still no art by then. Resolves with the art the rig draws. */
export function loadStandin() {
  if (!standin) standin = import("./art/standin.js").then((m) => { if (!ART) useArt(m.default); return ART; });
  return standin;
}
