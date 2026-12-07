import { useTranslation } from "react-i18next";

import en from "@/locale/en.json";

/**
 * Registers the plugin's English strings with the host's i18next instance
 * before the first render.
 *
 * care_fe loads a plugin's `locale/<lng>.json` from the origin of its plug
 * config URL, which misses when the plugin is hosted under a path (for
 * example GitHub Pages) or has no plug config, and the panel then shows raw
 * keys. Bundling the strings avoids that. The keys are prefixed `vitals__`,
 * so they cannot clash with the host's keys, and existing values are not
 * overwritten (a translation loaded from a locale file still wins).
 */
export function usePluginStrings() {
  const { i18n } = useTranslation();
  const ns = (i18n.options.defaultNS as string | undefined) ?? "translation";
  if (!i18n.hasResourceBundle("en", ns) || !i18n.exists("vitals__title", { lng: "en", ns })) {
    i18n.addResourceBundle("en", ns, en, true, false);
  }
}
