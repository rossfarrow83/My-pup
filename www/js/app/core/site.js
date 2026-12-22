/* Where the public site lives, for links that leave the device (hand-over links, calendar files, share card). */

/* ---------- Hand-over to another phone (turn-based; live sync needs a backend) ---------- */
/* The live site's address: config.js siteUrl when it is an https address ending in "/" (so moving the site to another
   host, docs/hosting-cloudflare.md, is a config.js change), else the GitHub Pages address it has always been. */
const FALLBACK = "https://rossfarrow83.github.io/My-pup/";
const fromConfig = (() => { const s = window.TR_CONFIG && window.TR_CONFIG.siteUrl; return typeof s === "string" && /^https:\/\/[a-z0-9.-]+(:\d+)?\/([^\s?#"'<>]*\/)?$/i.test(s.trim()) ? s.trim() : ""; })();
export const HOSTED = fromConfig || FALLBACK;
export const baseUrl = () => (/^https?:$/.test(location.protocol) && !/claude/i.test(location.hostname) && !window.Capacitor ? location.origin + location.pathname : HOSTED);
