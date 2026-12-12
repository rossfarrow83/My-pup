/* "Issued with <organisation>" on the public certificate check (verify.html), the partners2 flag (docs/partners2.md).
   js/pages.js adds this script only when the flag is on in config.js; with it off, the page is exactly as before.
   When the page's own check says a certificate is genuine, this asks partners2_certificate_brand (callable with the
   public key) whether its owner chose to show an organisation, and adds the organisation's name and its logo (a data:
   address an admin approved, so nothing is fetched from anywhere else). It never shows anything about the person.
   Wording: content/en/strings-partners2.json (portal.p2.verify.*), English like the rest of the page. */
import { setStrings, t } from "../js/app/core/i18n.js";

const TYPES = ["rescue", "breeder", "club", "council"];
const getJson = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
let ready = null;
const strings = () => (ready = ready || getJson("content/en/strings-partners2.json").then((s) => { setStrings(s || {}, s || {}, { id: document.documentElement.lang || "en" }); return !!s; }));

async function brandFor(code) {
  const cfg = window.TRPages && TRPages.config();
  if (!cfg || !cfg.ready || !code) return null;
  try {
    const res = await TRPages.supabasePost(cfg, "/rest/v1/rpc/partners2_certificate_brand", { p_code: code });
    if (!res.ok) return null;
    const rows = await res.json(), r = Array.isArray(rows) ? rows[0] : rows;
    return r && typeof r.org_name === "string" && r.org_name ? r : null;
  } catch (e) { return null; }
}

/* One look per result box: the check draws a new #result for every code. */
const seen = new WeakSet();
async function add(box) {
  if (seen.has(box)) return;
  seen.add(box);
  const code = (document.getElementById("code") || {}).value || new URLSearchParams(location.search).get("code") || "";
  const [ok, b] = await Promise.all([strings(), brandFor(code.trim().slice(0, 64))]);
  if (!ok || !b || !box.isConnected) return;
  const wrap = document.createElement("div"); wrap.className = "p2issued"; wrap.id = "p2-issued";
  if (typeof b.logo === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.logo)) {
    const img = document.createElement("img"); img.src = b.logo; img.alt = ""; img.width = 40; img.height = 40; img.className = "p2logo";
    wrap.appendChild(img);
  }
  const p = document.createElement("p"); p.textContent = t("portal.p2.verify.issued_with", { org: String(b.org_name).slice(0, 80) });
  wrap.appendChild(p);
  box.appendChild(wrap);
  if (TYPES.includes(b.org_type) && b.org_type === "breeder") {
    const n = document.createElement("p"); n.className = "small"; n.textContent = t("portal.p2.verify.breeder_note"); box.appendChild(n);
  }
}

const out = document.getElementById("out");
if (out) {
  const look = () => { const box = document.getElementById("result"); if (box && box.classList.contains("ok")) add(box); };
  new MutationObserver(look).observe(out, { childList: true });
  look();
}
