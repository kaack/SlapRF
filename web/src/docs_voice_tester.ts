import { initI18n, installDomI18nObserver, translateDomSubtree } from "./i18n";
import { VoiceTester } from "./widgets/VoiceTester";

async function mountDocsVoiceTesters(): Promise<void> {
  await initI18n({ baseUrl: "/docs/i18n", respectDocLang: true });
  installDomI18nObserver(document.body);
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-voice-tester]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new VoiceTester(host);
    translateDomSubtree(host);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void mountDocsVoiceTesters());
} else {
  void mountDocsVoiceTesters();
}
