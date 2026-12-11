/* What a person shares with a partner who invited them, and sending it. Only while they have chosen to share
   (the database refuses anything else), and only these three things:
     stops_done        how many of the 10 road stops are done
     test_parts        which test parts are passed: "theory", "hazards", "reading"
     certificate_code  the checkable code from "Get a code breeders can check" (account.js), once there is one
   Never answers, the diary, household names, the puppy's name or where the person lives. */
import { onAfterRender } from "../../core/registry.js";
import { S } from "../../core/state.js";
import { cloudOn } from "../account.js";
import { stopsDone } from "../road.js";
import { PV } from "./invite.js";

export function partnerSummary() {
  const T = S.test;
  return {
    stops_done: Math.max(0, Math.min(10, stopsDone())),
    test_parts: [[T.mc.passed, "theory"], [T.hz.passed, "hazards"], [T.rd.passed, "reading"]].filter((x) => x[0]).map((x) => x[1]),
    certificate_code: (S.certOnline && S.certOnline.code) || null
  };
}

/* The last summary sent to each organisation (this session only), so nothing is sent when nothing changed. */
let sent = {}, timer = null;
export function resetSent() { sent = {}; }
export async function pushNow() {
  clearTimeout(timer); timer = null;
  if (!cloudOn() || !TRCloud.user() || !PV.cohorts) return;
  const sum = partnerSummary(), key = JSON.stringify(sum);
  for (const c of PV.cohorts) {
    if (!c.sharing || sent[c.org_id] === key) continue;
    const r = await TRCloud.sharePartnerProgress(c.org_id, sum);
    if (r.ok) sent[c.org_id] = key;
  }
}
/* After each render: if anything shared has changed, send it a couple of seconds later (one call per change). */
onAfterRender(() => {
  if (!PV.cohorts || !PV.cohorts.some((c) => c.sharing) || !cloudOn() || !TRCloud.user()) return;
  const key = JSON.stringify(partnerSummary());
  if (PV.cohorts.every((c) => !c.sharing || sent[c.org_id] === key)) return;
  clearTimeout(timer); timer = setTimeout(pushNow, 1500);
});
