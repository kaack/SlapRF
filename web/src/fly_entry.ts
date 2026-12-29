import { installCustomSelects } from "./core/custom_select";
import { initAppTheme } from "./core/theme";
import { FlyApp } from "./fly/FlyApp";
import { initI18n, installDomI18nObserver } from "./i18n";

async function bootFly(): Promise<void> {
  initAppTheme();
  await initI18n({ baseUrl: "../i18n" });
  installDomI18nObserver(document.body);
  installCustomSelects();

  const root = document.getElementById("fly-app");
  if (!root) return;
  const app = new FlyApp(root);
  await app.start();
}

void bootFly();
