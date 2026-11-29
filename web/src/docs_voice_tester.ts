import { VoiceTester } from "./widgets/VoiceTester";

function mountDocsVoiceTesters(): void {
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-voice-tester]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new VoiceTester(host);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDocsVoiceTesters);
} else {
  mountDocsVoiceTesters();
}
