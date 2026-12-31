/* What the always-loaded modules share with the puppy prep circles (docs/code-notes.md). */
import { flag } from "../core/flags.js";

/* The meetups flag: off, the whole prep circles card (and its badge) is left out, so store builds can ship with accounts on
   and meet-ups off (docs/moderation-policy.md). On, everything is exactly as before the flag existed. */
export const meetupsOn = () => flag("meetups") === true;
export let comm = { profile: undefined, list: null, listArea: "", loading: false, busy: false, msg: "", create: false, report: null };
/* circles.js sets html to its card (circlesHtml); until it has loaded, or with the flag off, there is no card. */
export const circlesSlot = { html: null };
export const circlesCard = () => (typeof circlesSlot.html === "function" ? circlesSlot.html() : "");
