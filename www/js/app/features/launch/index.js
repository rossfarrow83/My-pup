/* The launch kit in the app (launchKit flag, off by default; docs/launch-kit.md). Loaded only with the flag on, after
   the first screen (main.js later(..., { after: true })), so with the flag off nothing here is fetched or run.

   1. Campaign source capture: a link into the app may carry campaign tags (utm_source, utm_medium, utm_campaign,
      utm_content) and a friend's waitlist invite code (?invite=CODE). They are read once, taken out of the address bar,
      and kept as campaign.js says: the invite on this device (it is what the person followed), the tags ONLY with usage
      statistics consent (otherwise in memory for this page load). One usage statistics event, campaign_arrived, with
      the tags and whether an invite came too; like every event it is sent only if the person agrees (js/telemetry.js
      holds events from before an answer in memory and drops them on "No thanks"). Once per page load.
   2. "Share your progress" (features/share.js, the L-plate progress card in Me) carries the person's own waitlist
      invite link instead of the site's address while the waitlist is open (they joined on join.html on this device and
      config.js launchAt has not come yet), with a line saying so; launch_invite_shared when that card is shared,
      downloaded or its link copied. From launchAt on, the card is exactly as without the flag. */
import { addStrings } from "../../core/content.js";
import { t } from "../../core/i18n.js";
import { onAfterRender } from "../../core/registry.js";
import { HOSTED } from "../../core/site.js";
import { $ } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { SHARE_LINK } from "../share.js";
import { analyticsConsent, capture, inviteUrl, launchPhase, readStore, strippedUrl } from "./campaign.js";

addStrings("launch");

const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();
const memory = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const consent = () => { try { return window.TRTelemetry ? TRTelemetry.consent() === "granted" : analyticsConsent(store || memory); } catch (e) { return false; } };

/* What this page load brought (kept for the tests and the console: window.TR.launch). */
export const LK = { tags: null, invite: "", sentArrival: false };

export function arrive(search = location.search) {
  const r = capture(store || memory, search, consent());
  LK.tags = r.tags && search && /utm_/.test(search) ? r.tags : null;
  LK.invite = r.invite;
  const clean = strippedUrl(location.href);
  if (clean) { try { history.replaceState(history.state, "", clean); } catch (e) { /* the address keeps them */ } }
  if ((LK.tags || LK.invite) && !LK.sentArrival) {
    LK.sentArrival = true;
    /* only the tags the link had (an empty one is not a valid id), and whether an invite came, never its code */
    track("campaign_arrived", Object.assign({}, LK.tags || {}, { invite: !!LK.invite }));
  }
}

/* The invite link the share card carries, or "" when it should carry the site's address. */
export function shareInvite(now = Date.now()) {
  const rec = readStore(store || memory, now);
  if (!rec.own || launchPhase(window.TR_CONFIG || {}, now).phase === "open") return "";
  return inviteUrl(HOSTED, rec.own.code);
}

onAfterRender(() => {
  SHARE_LINK.url = shareInvite();
  const card = $("#share");
  if (card && SHARE_LINK.url && !$("#lk-share-note")) {
    const p = document.createElement("p"); p.className = "small"; p.id = "lk-share-note"; p.textContent = t("launch.share_note");
    const line = $("#share-line"); if (line) line.after(p); else card.appendChild(p);
  }
});
/* The card's own buttons (features/share.js): count a share of the invite link, never the link or the code. */
document.addEventListener("click", (e) => {
  const b = e.target && e.target.closest && e.target.closest("#share-go, #share-dl, #share-copy");
  if (!b || !SHARE_LINK.url) return;
  track("launch_invite_shared", { method: b.id === "share-go" ? "share" : b.id === "share-dl" ? "download" : "link" });
}, true);

arrive();
SHARE_LINK.url = shareInvite();
if (window.TR) window.TR.launch = { LK, arrive, shareInvite };
