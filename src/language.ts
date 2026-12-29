import { gameLang, lang, t, tGame } from "longshot/i18n";
import { signal } from "./signal.ts";

const changed = signal();
let language = lang();

// The game language is fixed at startup. Keep settings and HUD layout labels in the menu language.
export const chineseGame = gameLang() === "zh-Hans";
export const mapText = chineseGame ? tGame : t;
export const mapLanguage = () => chineseGame ? "zh-Hans" : lang();

export function menuLanguage(): string {
  return language;
}

export function onMenuLanguage(listener: () => void) {
  changed.on(listener);
}

export function followMenuLanguage() {
  const now = lang();
  if (now === language)
    return;
  language = now;
  changed.emit();
}
