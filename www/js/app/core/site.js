/* Where the public site lives, for links that leave the device (hand-over links, calendar files, share card). */

/* ---------- Hand-over to another phone (turn-based; live sync needs a backend) ---------- */
export const HOSTED = "https://rossfarrow83.github.io/My-pup/";
export const baseUrl = () => (/^https?:$/.test(location.protocol) && !/claude/i.test(location.hostname) && !window.Capacitor ? location.origin + location.pathname : HOSTED);
