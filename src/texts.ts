import { lang, t } from "longshot/i18n";
import { NOTE_KEYS } from "./data.ts";
import { gameName, namesVersion } from "./names.ts";

let language = lang(), namesSeen = namesVersion(), version = 0;

export function textOrEmpty(key: string, vars?: Record<string, string>): string {
  const v = t(key, vars);
  return v === key ? "" : v;
}

export function gameText(key: string): string {
  return gameName(key) ?? textOrEmpty(key);
}

export function note(id: string, field: string): string {
  const key = `notes.${id}.${field}`;
  return NOTE_KEYS.has(key) ? textOrEmpty(key) : "";
}

export function needsLine(id: string): string {
  const needs = note(id, "r");
  return needs ? textOrEmpty("map.needs", { item: needs }) : "";
}

export function textsVersion(): number {
  const languageNow = lang(), namesNow = namesVersion();
  if (languageNow !== language || namesNow !== namesSeen) {
    language = languageNow;
    namesSeen = namesNow;
    version++;
  }
  return version;
}
