/* The brand: product name, tagline, site address and the mark's colours, from www/brand.json (loaded with the
   content at start-up). Interface wording uses {brand} for the product name, so a rebrand is a change to
   brand.json (then run `npm run brand` to update the static copies: see docs/ARCHITECTURE.md, Rebrand). */
export const BRAND = {};
export function setBrand(b) { Object.assign(BRAND, b || {}); }
