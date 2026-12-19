import { save } from "longshot/storage";
import { hasData, whenData } from "./data.ts";
import { MAX_PINS } from "./limits.ts";
import { debug, orWarn } from "./log.ts";
import { isOn, onOpt } from "./options.ts";
import { signal } from "./signal.ts";
import { spotOf } from "./things.ts";

export type Pin = { row: string; page: string; key: string };

const SAVE_KEY = "pins";
const pinsChanged = signal();
let pins: Pin[] = [];
let dropped = 0;

const pinOf = (page: string, row: string): Pin => ({ row, page, key: `${page}|${row}` });
const pinLimit = () => (isOn("pins_many") ? MAX_PINS : 1);

function persist() {
  const kept = pins.map((p) => [p.page, p.row]);
  orWarn("the pins can't be kept with the save", () => save.set(SAVE_KEY, kept));
  pinsChanged.emit();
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
  if (!hasData())
    return;
  pins = [];
  dropped = 0;
  for (const x of savedPins())
    if (Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string" && spotOf(x[0], x[1]))
      keepOnce(pinOf(x[0], x[1]));
    else {
      dropped++;
      debug(`the pin ${x} is no longer on its page: dropped`);
    }
  keepLatest(pinLimit());
  pinsChanged.emit();
}

export function togglePin(row: string, page: string) {
  const i = pins.findIndex((p) => p.row === row && p.page === page);
  if (i >= 0) {
    pins.splice(i, 1);
    debug(`unpinned ${row} (${page}): ${pins.length} pinned`);
  } else {
    pins.push(pinOf(page, row));
    keepLatest(pinLimit());
    debug(`pinned ${row} (${page}): ${pins.length} pinned`);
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

export function isPinned(row: string, page: string): boolean {
  return pins.some((p) => p.row === row && p.page === page);
}

export function pinnedOn(page: string): string[] {
  return pins.filter((p) => p.page === page).map((p) => p.row);
}

export function droppedPins(): number {
  return dropped;
}

export function anyPins(): boolean {
  return pins.length > 0;
}

export function onPins(listener: () => void) {
  pinsChanged.on(listener);
}

export function pinnedIds(): Set<string> {
  return new Set(pins.map((p) => p.row));
}

onOpt("pins_many", () => {
  if (!isOn("pins_many") && keepLatest(1))
    persist();
});
save.loaded.on(load);
whenData(load);
