/* What the modules that always load share with the puppy prep circles (features/circles.js, loaded with the meetups
   flag only, after the first screen): the flag, the meet-ups state that signing in or out and changing the area reset
   (features/account.js, features/local.js), and the slot circles.js fills with its card for Near you. Kept apart so
   those modules do not import circles.js, which would fetch it with the flag off. */
import { flag } from "../core/flags.js";

/* The meetups flag: off, the whole prep circles card (and its badge) is left out, so store builds can ship with accounts on
   and meet-ups off (docs/moderation-policy.md). On, everything is exactly as before the flag existed. */
export const meetupsOn = () => flag("meetups") === true;
export let comm = { profile: undefined, list: null, listArea: "", loading: false, busy: false, msg: "", create: false, report: null };
/* circles.js sets html to its card (circlesHtml); until it has loaded, or with the flag off, there is no card. */
export const circlesSlot = { html: null };
export const circlesCard = () => (typeof circlesSlot.html === "function" ? circlesSlot.html() : "");
