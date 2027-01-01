/* What the flag-gated modules wanted before the Road need from the course's screens, without loading them
   (docs/code-notes.md, "The course's screens"). The screens load after the Road (main.js, the later(...) lines marked
   { screen: true }), unless this page load needs them before it; a module wanted before the Road that imported one
   would bring them all in before it. So these modules import this instead: the screens' extension points they fill
   (kept here, and re-exported by the screens' own modules, so it is the same object), a few small helpers, and the
   screens' modules themselves once they have run. */
import { earlyLoaded, laterLoaded, laterPending } from "../core/lazy.js";
import { S } from "../core/state.js";

/* ---------- The screens' modules, once they are in ----------
   core/lazy.js resolves earlyLoaded with the modules loaded before the first screen, by their name in main.js, and
   adds those loaded after it to the same object as each runs; their content is loaded once they all have, and
   laterPending() is false from then on (main.js laterDone, before it draws the screen again). A screen's module counts
   as in from then, or from earlyLoaded when the screens loaded before the first screen (their content then comes
   before the first render), so its data is there as well as its code. */
let ALL = null, IN = {};
earlyLoaded.then((m) => { ALL = m; IN = Object.assign({}, m); }, () => { /* reported by main.js loadFailed */ });
/* A screen's module by its name in main.js (later(course, "name", ...)) once it is in, else null. */
export const screenMod = (name) => { if (ALL && IN !== ALL && !laterPending()) IN = ALL; return IN[name] || null; };
/* fn(module) at once if that screen's module is in, else as soon as it is (with the modules before the first screen,
   or with those after it); never if it did not load. The button b, if given, is marked busy meanwhile, as
   core/events.js does for a tap on a button nothing has registered yet. */
export function whenScreen(name, fn, b) {
  const now = screenMod(name); if (now) return fn(now);
  if (b) b.setAttribute("aria-busy", "true");
  earlyLoaded.then(() => screenMod(name) || laterLoaded.then(() => screenMod(name))).catch(() => null).then((m) => {
    if (b) b.removeAttribute("aria-busy");
    if (m && (!b || b.isConnected)) fn(m);
  });
}

/* ---------- Their extension points (the screens' modules re-export them) ---------- */
/* Notifications (nativePush flag, features/notify/): once that module has loaded it sets these, and every reminder
   goes through it (one permission flow, categories, quiet hours, a daily cap, deep links on tap). They stay null with
   the flag off, and everything in features/trial/reminders.js is exactly as before.
     submit(source, items)  schedules a source's reminders: [{ id, at, win, title, body, cat, route, extra }]
     ask(cat)               the explain-first card, then the system prompt: "granted" | "denied" | "later"
     tap                    set when it handles taps on a reminder itself
     web(n, tag)            false to hold back a browser notification (category off, quiet hours, the cap) */
export const notifyExt = { submit: null, ask: null, tap: null, web: null };
/* The live trial (features/trial/live.js): live households (features/live/, liveHouseholds flag) fill these in; with
   the flag off they stay empty.
   actor(x): who is answering on this phone (otherwise whoever covers that part of the day).
   told: functions called with (moment, who, opt) after this phone answers a moment. */
export const liveExt = { actor: null, told: [] };
/* Other features draw on the share card last: SHARE_DRAW.push((g, W, H) => ...) (features/backers.js adds a rosette;
   features/share.js draws them). */
export const SHARE_DRAW = [];

/* ---------- Small helpers they share ---------- */
/* Native notifications (@capacitor/local-notifications, through window.Capacitor.Plugins), or null. */
export const lnPlugin = () => { try { const C = window.Capacitor; if (window.claude || !C || !C.Plugins || !C.Plugins.LocalNotifications) return null; if (typeof C.isNativePlatform === "function" && !C.isNativePlatform()) return null; return C.Plugins.LocalNotifications; } catch (e) { return null; } };
/* Browser notifications, where there are no native ones. */
export const webNote = () => { try { return !window.claude && !lnPlugin() && typeof window.Notification === "function" && typeof Notification.requestPermission === "function"; } catch (e) { return false; } };
/* More than one person in the household on this phone (features/household.js). */
export const shared = () => S.house.people.length > 1;
