import { save } from "longshot/storage";
import { entryRecord, onPage, plainEntry } from "./data.ts";
import { MAX_PINS } from "./limits.ts";
import { debug, orWarn } from "./log.ts";
import { isOn, onOpt } from "./options.ts";
import { signal } from "./signal.ts";

export type Pin = { entry: string; page: string; key: string };

const SAVE_KEY = "pins";
const pinsChanged = signal();
let pins: Pin[] = [];
let version = 0;

const pinOf = (page: string, entry: string): Pin => ({ entry, page, key: `${page}|${entry}` });
const pinLimit = () => (isOn("pins_many") ? MAX_PINS : 1);

function changed() {
  version++;
  pinsChanged.emit();
}

function persist() {
  const kept = pins.map((p) => [p.page, p.entry]);
  orWarn("the pins can't be kept with the save", () => save.set(SAVE_KEY, kept));
  changed();
}

function savedPins(): unknown[] {
  const v = orWarn("the pins can't be read from the save", () => save.get(SAVE_KEY));
  return Array.isArray(v) ? v : [];
}

function keepOnce(pin: Pin) {
  if (!pins.some((p) => p.key === pin.key))
    pins.push(pin);
}

function keepLatest(n: number): boolean {
  if (pins.length <= n)
    return false;
  pins = pins.slice(-n);
  return true;
}

function load() {
  pins = [];
  for (const x of savedPins())
    if (Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string" && onPage(x[0], x[1]))
      keepOnce(pinOf(x[0], plainEntry(x[0], x[1])));
    else
      debug(`the pin ${x} is no longer on its page: dropped`);
  keepLatest(pinLimit());
  changed();
}

export function togglePin(entry: string, page: string) {
  const i = pins.findIndex((p) => p.entry === entry && p.page === page);
  if (i >= 0) {
    pins.splice(i, 1);
    debug(`unpinned ${entry} (${page}): ${pins.length} pinned`);
  } else {
    pins.push(pinOf(page, entry));
    keepLatest(pinLimit());
    debug(`pinned ${entry} (${page}): ${pins.length} pinned`);
  }
  persist();
}

export function unpin(p: Pin) {
  pins = pins.filter((q) => q !== p);
  persist();
}

export function currentPins(): readonly Pin[] {
  return pins;
}

export function isPinned(entry: string, page: string): boolean {
  return pins.some((p) => p.entry === entry && p.page === page);
}

export function pinnedOn(page: string): string[] {
  return pins.filter((p) => p.page === page).map((p) => p.entry);
}

export function anyPins(): boolean {
  return pins.length > 0;
}

export function pinsVersion(): number {
  return version;
}

export function onPins(listener: () => void) {
  pinsChanged.on(listener);
}

export function pinnedIds(): Set<string> {
  return new Set(pins.flatMap((p) => entryRecord(p.entry)?.id ?? []));
}

onOpt("pins_many", () => {
  if (!isOn("pins_many") && keepLatest(1))
    persist();
});
save.loaded.on(load);
load();
