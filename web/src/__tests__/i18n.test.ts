import { describe, expect, it } from "./harness";
import {
  docsUrl,
  getActiveLocale,
  getLocalePreference,
  LOCALE_STORAGE_KEY,
  resolveEffectiveLocale,
  setLocale,
  setLocaleSyncForTest,
  t,
  th,
  translateDomSubtree,
  tRich,
  tx,
} from "../i18n";

describe("i18n YAML runtime & DOM localization", () => {
  it("resolves locale from URL, saved preference, and browser navigator.languages", () => {
    expect(
      resolveEffectiveLocale({
        preference: "auto",
        urlLang: "es",
        navLanguages: ["en-US"],
      })
    ).toBe("es");

    expect(
      resolveEffectiveLocale({
        preference: "auto",
        urlLang: null,
        navLanguages: ["es-MX", "en-US"],
      })
    ).toBe("es");

    expect(
      resolveEffectiveLocale({
        preference: "en",
        urlLang: null,
        navLanguages: ["es-ES"],
      })
    ).toBe("en");

    expect(
      resolveEffectiveLocale({
        preference: "auto",
        urlLang: null,
        navLanguages: ["ja-JP", "ko-KR"],
      })
    ).toBe("en");
  });

  it("loads compiled Spanish YAML bundle over /i18n/es.json and switches live", async () => {
    await setLocale("es");
    expect(getActiveLocale()).toBe("es");
    expect(getLocalePreference()).toBe("es");
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("es");
    expect(document.documentElement.lang).toBe("es");
    expect(t("nav.routes.races")).toBe("Carreras");
    expect(t("nav.routes.setup")).toBe("Ajustes");
    expect(docsUrl("slaprf-link/")).toBe("/docs/es/slaprf-link/");

    await setLocale("en");
    expect(getActiveLocale()).toBe("en");
    expect(document.documentElement.lang).toBe("en");
    expect(t("nav.routes.races")).toBe("Races");
    expect(docsUrl("slaprf-link/")).toBe("/docs/slaprf-link/");
  });

  it("escapes HTML in th(), supports tRich() slots, and reversibly localizes DOM subtrees without touching .mono", () => {
    setLocaleSyncForTest("es", {
      messages: {
        "common.auto_with_detected": "Automático ({lang})",
      },
      phrases: {
        "Races": "Carreras",
        "Start {heat}": "Iniciar {heat}",
        "Collapse left navigation": "Contraer navegación lateral",
      },
    });

    expect(th("common.auto_with_detected", { lang: "<ES>" })).toBe("Automático (&lt;ES&gt;)");

    const host = document.createElement("div");
    host.innerHTML = `
      <button type="button" title="Collapse left navigation">Races</button>
      <span class="action-lbl">Start Heat 1</span>
      <span class="mono">Races</span>
      <span data-callsign="1">Races</span>
    `;
    translateDomSubtree(host);

    const btn = host.querySelector("button")!;
    const action = host.querySelector(".action-lbl")!;
    const mono = host.querySelector(".mono")!;
    const callsign = host.querySelector("[data-callsign]")!;

    expect(btn.textContent).toBe("Carreras");
    expect(btn.getAttribute("title")).toBe("Contraer navegación lateral");
    expect(action.textContent).toBe("Iniciar Heat 1");
    expect(mono.textContent).toBe("Races");
    expect(callsign.textContent).toBe("Races");
    expect(tx("Races")).toBe("Carreras");

    // Switching back to English restores original text and attributes losslessly.
    setLocaleSyncForTest("en");
    translateDomSubtree(host);
    expect(btn.textContent).toBe("Races");
    expect(btn.getAttribute("title")).toBe("Collapse left navigation");
    expect(action.textContent).toBe("Start Heat 1");

    const rich = tRich(
      "common.auto_with_detected",
      { b: (lbl) => `<strong>${lbl}</strong>` },
      { lang: "ES" }
    );
    expect(rich).toBe("Auto (ES)");
  });
});
