/* Drawings that are rebuilt rather than updated (every kitten room, the Puppy tab's puppy after a trick) move from the
   host's last pose to the new one: the new drawing starts in the last pose and takes its own on the next frame, so the
   CSS transitions run (art2 flag). No movement with reduced motion, or for still pictures. Shared by the puppy and the
   kitten, so it imports nothing of either; addStyle too. */
import { S } from "../../core/state.js";

/* Reduced motion: the simulation's Motion setting if there is one, else the system's (as pupanim/rig.js reducedNow). */
export function reduced() {
  const m = S && S.sim && S.sim.settings && S.sim.settings.motion;
  if (m === "on") return true;
  if (m === "off") return false;
  try { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; }
}

const last = new Map();   /* host id -> the pose it showed last */
/* host: the element around the drawing (with an id); attr: the svg attribute that holds the pose; onMove(svg, from,
   to): called as the new pose is set (the puppy plays its poses on the way, motion.js). */
export function morph(host, attr, onMove) {
  if (!host || !host.id) return;
  const svg = host.querySelector("svg[" + attr + "]"); if (!svg || svg.__a2seen) return;   /* each drawing once */
  svg.__a2seen = true;
  const to = svg.getAttribute(attr), from = last.get(host.id);
  last.set(host.id, to);
  if (!from || from === to || reduced() || svg.matches(".pr-still, .k2-still, .pr-reduced, .k2-reduced")) return;
  svg.setAttribute(attr, from);
  requestAnimationFrame(() => requestAnimationFrame(() => { svg.setAttribute(attr, to); if (onMove) onMove(svg, from, to); }));
}

/* Adds a stylesheet once: a <style> element (style-src allows inline styles), so it also works in the single file. */
export function addStyle(id, css) {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const s = document.createElement("style");
  s.id = id; s.textContent = css;
  document.head.appendChild(s);
}
