/* Language choice in Me, Settings. Shown only when more than one locale is switched on (flags.locales in
   www/config.js); each needs www/content/<locale>/. Changing it saves S.locale and reloads, because content and
   wording are loaded once at start-up (core/content.js). */
import { FLAGS } from "../core/flags.js";
import { LOCALE, t } from "../core/i18n.js";
import { onChange } from "../core/registry.js";
import { S, save } from "../core/state.js";

const nameOf = (id) => { try { return new Intl.DisplayNames([id], { type: "language" }).of(id) || id; } catch (e) { return id; } };

export function languageHtml() {
  if (FLAGS.locales.length < 2) return "";
  const opts = FLAGS.locales.map((id) => `<option value="${id}" ${id === LOCALE.id ? "selected" : ""}>${nameOf(id)}</option>`).join("");
  return `<div class="row"><div class="grow"><h3><label for="me-locale">${t("language.language")}</label></h3></div><select id="me-locale">${opts}</select></div>`;
}

onChange("#me-locale", (el) => {
  if (!FLAGS.locales.includes(el.value)) return;
  S.locale = el.value; save(); location.reload();
});
