/* Language choice in Me, Settings. Shown only when more than one locale is switched on (flags.locales in
   www/config.js); each needs www/content/<locale>/. Changing it saves S.locale and reloads, because content and
   wording are loaded once at start-up (core/content.js). */
import { FLAGS } from "../core/flags.js";
import { LOCALE, setPlace, t } from "../core/i18n.js";
import { onBeforeRender, onChange } from "../core/registry.js";
import { S, save } from "../core/state.js";
import { reloadFocused } from "../core/ui.js";

/* Numbers, dates and money follow where the person lives (de-AT in Austria, de-CH and CHF in Swiss cantons),
   checked on every render because the place can change in Settings. */
onBeforeRender(() => setPlace(S.nation), 5);

/* Each language is named in itself (Deutsch, Cymraeg), marked with its lang so screen readers say it right (3.1.2). */
/* The app's own languages by name: a browser without Welsh data in Intl would otherwise list it as "Welsh". */
const OWN_NAMES = { en: "English", de: "Deutsch", cy: "Cymraeg" };
const nameOf = (id) => { if (OWN_NAMES[id]) return OWN_NAMES[id]; try { return new Intl.DisplayNames([id], { type: "language" }).of(id) || id; } catch (e) { return id; } };

export function languageHtml() {
  if (FLAGS.locales.length < 2) return "";
  const opts = FLAGS.locales.map((id) => `<option value="${id}" lang="${id}" ${id === LOCALE.id ? "selected" : ""}>${nameOf(id)}</option>`).join("");
  return `<div class="row"><div class="grow"><h3><label for="me-locale">${t("language.language")}</label></h3></div><select id="me-locale" class="sel">${opts}</select></div>`;
}

onChange("#me-locale", (el) => {
  if (!FLAGS.locales.includes(el.value)) return;
  S.locale = el.value; save(); reloadFocused("#me-locale");
});
