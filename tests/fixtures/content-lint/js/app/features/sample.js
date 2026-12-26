/* Fixture for the hard-coded English check (scripts/js-english.mjs, tests/content-lint.test.mjs). Never loaded.
   The lines marked FOUND are English a person would see; the rest are not shown, or are wording keys. */
import { t } from "../core/i18n.js";

export function sample(el, on, id, x, e, comm, w, h) {
  say("Saving...");                                                   // FOUND
  toast("Saved");                                                     // FOUND
  el.textContent = "Done";                                            // FOUND
  comm.msg = "Left the meet-up";                                      // FOUND
  el.setAttribute("aria-label", "Open menu");                         // FOUND
  if (!window.confirm("Delete this meet-up?")) return;                // FOUND
  const later = "Something went wrong, try again.";                   // FOUND (a sentence)
  const html = `<button aria-label="Close">${t("x.close")}</button>
    <p>${t("x.a")}</p><p>Nothing here yet.</p>
    <b>${on ? "On" : "Off"}</b>
    <input id="n" placeholder="${x || "Your name"}">`;                // FOUND: Close, Nothing here yet., On, Off, Your name

  /* not shown, or not English */
  console.warn("Could not load the file");
  if (!x) throw new Error("Bad input here");
  track("meetup_created", { format: "walk" });
  el.className = "btn ghost";
  const box = $("#comm-msg .small");
  const div = `<div class="${on ? "btn sel" : "btn"}" data-id="${id}">${t("x.label")}</div>`;
  const svg = `<svg fill="${on ? "#EEE" : "#123456"}" aria-hidden="true"></svg>`;
  if (e.key === "Escape") say(t("x.closed"));
  const re = /Don't "quote" me/, half = w / 2, third = h / 3;
  say(t("circles.saving"));
  // say("In a comment")
  /* toast("Also a comment") */
  el.textContent = ".x{color:red}";
  const brand = x || "Example Brand";                                 // allowed in the test's allowlist (a made-up name: never the real brand, which a rebrand rewrites)
  return [later, html, box, div, svg, re, half, third, brand];
}
