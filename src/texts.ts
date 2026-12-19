import { lang, t } from "longshot/i18n";
import english from "../strings/en.json" with { type: "json" };
import { namesVersion } from "./names.ts";

let language = lang(), namesSeen = namesVersion(), version = 0;

export function textOrEmpty(key: string, vars?: Record<string, string>): string {
  const v = t(key, vars);
  return v === key ? "" : v;
}

function leaves(node: unknown, path: string, into: Set<string>): Set<string> {
  if (node && typeof node === "object")
    for (const [key, value] of Object.entries(node))
      leaves(value, `${path}.${key}`, into);
  else
    into.add(path);
  return into;
}

const NOTE_KEYS = leaves(english.notes, "notes", new Set());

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
