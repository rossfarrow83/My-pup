/* The share sheet in the iOS and Android apps (nativeShare flag, off by default; docs/store-review.md): the share card
   goes through @capacitor/share, the system share sheet. The picture is written to the app's cache folder with
   @capacitor/filesystem and shared with the line and the site link. If the picture cannot be written, the line and the
   link are shared on their own. On the web, or with the flag off, the "share" action is the usual one in
   features/share.js (Web Share with the picture where the browser allows it, otherwise download and copy link).
   main.js loads it after the first screen, after share.js (one of the course's screens), whose "share" action it
   replaces; the rest of the native app's touches are in store/native.js. */
import { flag } from "../../core/flags.js";
import { t } from "../../core/i18n.js";
import { registerAction } from "../../core/registry.js";
import { HOSTED } from "../../core/site.js";
import { S } from "../../core/state.js";
import { $, esc } from "../../core/ui.js";
import { track } from "../../core/util.js";
import { stopsDone } from "../road.js";
import { makeShare, shareCanvas, shareText } from "../share.js";
import { plugin } from "./native.js";

export const ON = flag("nativeShare");

const FILE = "trial-run-progress.png";
async function writePicture(c) {
  const fs = plugin("Filesystem"); if (!fs || typeof fs.writeFile !== "function") return "";
  try {
    const data = c.toDataURL("image/png").split(",")[1] || "";
    const r = await fs.writeFile({ path: FILE, data, directory: "CACHE", recursive: true });
    return r && typeof r.uri === "string" ? r.uri : "";
  } catch (e) { return ""; }
}
export async function nativeShareCard() {
  const out = $("#share-out"), sh = plugin("Share"); if (!out) return;
  if (!sh || typeof sh.share !== "function") return makeShare();
  out.innerHTML = `<p class="small">${t("share.making_the_picture")}</p>`;
  const withName = !!S.share.withName && !!(S.share.me || "").trim(), line = shareText(withName), c = await shareCanvas(withName);
  const uri = await writePicture(c);
  out.innerHTML = `<img class="share-img" id="share-img" src="${c.toDataURL("image/png")}" alt="${t("share.a_picture_of_the_puppy", { v1: esc(line) })}">
    <button class="btn" id="share-native">${t("share.share")}</button><p class="small" id="share-st"></p>`;
  const st = (m) => { const n = $("#share-st"); if (n) n.textContent = m; };
  const go = $("#share-native");
  if (go) go.addEventListener("click", async () => {
    try {
      const opts = { text: line, url: HOSTED, dialogTitle: t("share.share") };
      if (uri) opts.files = [uri];
      await sh.share(opts);
      st(t("share.shared")); track("share_card", { method: "native", stops: stopsDone(), name: withName, picture: !!uri });
    } catch (e) {
      /* Both plugins report a closed share sheet as "Share canceled". */
      st(/cancel/i.test(String((e && e.message) || e)) ? t("share.not_shared") : t("share.sharing_did_not_work_here"));
    }
  });
}
export const useNativeShare = () => ON && !!plugin("Share");
if (ON) registerAction("share", () => (useNativeShare() ? nativeShareCard() : makeShare()));
