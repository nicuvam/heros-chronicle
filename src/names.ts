import { read } from "longshot/content";
import { lang } from "longshot/i18n";
import { NAME_SECTIONS } from "./data.ts";
import { warnOnce } from "./log.ts";

type Label = { file: string; label: string };
const READS_AT_ONCE = 16;
const LABELS = new Map(Object.entries(NAME_SECTIONS).flatMap(([section, { file, labels }]) =>
  Object.entries(labels).map(([id, label]): [string, Label] => [`${section}.${id}`, { file, label }])));
const names = new Map<string, string>();
let namesLanguage = "";
let namesChanged = 0;

const gameLanguage = () => (lang().split("-")[0] === "ru" ? "ru" : "en");

function unread(e: unknown) {
  warnOnce("names", "the game's names can't be read, their ids instead", e);
}

async function readAll(language: string) {
  names.clear();
  namesChanged++;
  namesLanguage = language;
  const all = [...LABELS];
  try {
    for (let i = 0; i < all.length && language === namesLanguage; i += READS_AT_ONCE)
      await Promise.all(all.slice(i, i + READS_AT_ONCE).map(([key, { file, label }]) =>
        read.text(file, label, { language }).then((v) => {
          if (v && language === namesLanguage) {
            names.set(key, v);
            namesChanged++;
          }
        }, unread)));
  } catch (e) {
    unread(e);
  }
}

export function gameName(key: string): string | undefined {
  if (!LABELS.has(key))
    return undefined;
  if (gameLanguage() !== namesLanguage)
    readAll(gameLanguage());
  return names.get(key) ?? "";
}

export function namesVersion(): number {
  return namesChanged;
}

readAll(gameLanguage());
