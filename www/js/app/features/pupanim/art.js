/* Which art the animated puppy draws. The rig only ever reads ART, so new art from an illustrator is one new file in
   art/ with the same shape as art/standin.js (docs/puppy-art-spec.md) and one changed line here. useArt(a) swaps it at
   run time (the art2 flag's redrawn puppy, features/art2/, does this when it loads); ART is a live binding, so every
   puppy built after the call uses the new art. */
import STANDIN from "./art/standin.js";

export let ART = STANDIN;
export function useArt(a) { ART = a || STANDIN; }
