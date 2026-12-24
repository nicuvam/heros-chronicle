import { has } from "longshot";
import { flags, mapLoaded, state } from "longshot/game";
import { catalogue, changed, states } from "longshot/progress";
import { save } from "longshot/storage";
import { LINES, onlyOtherAge, row as rowOf, type Row, type Test } from "./data.ts";
import { parseNeeds } from "./gamedata/lines.ts";
import { GAME } from "./gamedata/tables.ts";
import { orIfRefused, warn, warnOnce } from "./log.ts";
import { inPlay } from "./paused.ts";
import { signal } from "./signal.ts";

type State = "done" | "available" | "locked";
export type Block = { age?: number; night?: true; needs?: true };

const unreadable = new Set<string>();
const placementsDone = new Map<string, boolean>();
const resettingPlacements = new Set<string>();
const checkedNow = new Set<string>();
const position = new Map<string, number>();
const catalogueNeeds = new Map<string, string[][][]>();
const statesChanged = signal();
const DAY_STARTS_AT = 6, NIGHT_STARTS_AT = 18;
let known: (State | null)[] = [];
let readTogether = has("game.flags.placements");

export const onStates = statesChanged.on;

function readFlag<T>(read: (name: string) => T, name: string): T | null {
  if (unreadable.has(name))
    return null;
  return orIfRefused<T | null>(() => read(name), (e) => {
    if (inPlay(state().mode))
      unreadable.add(name);
    warnOnce(`flag:${name}`, `the game's flag ${name} can't be read`, e);
    return null;
  });
}

export function flagValue(name: string): number | null {
  return readFlag(flags.get, name);
}

export function flagSet(name: string): boolean | null {
  const v = flagValue(name);
  return v === null ? null : v !== 0;
}

export function gameFlag(name: string): boolean {
  return flagSet(name) === true;
}

export function ruleValue(name: string): boolean | null {
  return readFlag(flags.evaluate, name);
}

export function gameRule(name: string): boolean {
  return ruleValue(name) === true;
}

export function conditionMet(name: string): boolean | null {
  return flags.kind(name) === "boolExp" ? ruleValue(name) : flagSet(name);
}

function placementDone(id: string): boolean {
  let done = placementsDone.get(id);
  if (done === undefined) {
    done = readFlag(flags.placement, id) === true;
    if (inPlay(state().mode) && !resettingPlacements.has(id))
      placementsDone.set(id, done);
  }
  return done;
}

export const placementRead = (id: string): boolean => placementsDone.has(id);

export function readPlacements(ids: readonly string[]) {
  if (!readTogether || !inPlay(state().mode))
    return;
  const unread = [...new Set(ids)].filter((id) => !placementsDone.has(id) && !resettingPlacements.has(id));
  if (!unread.length)
    return;
  const done = orIfRefused(() => flags.placements(unread), (e) => {
    readTogether = false;
    warnOnce("placements", "the game's placements can't be read together, one by one instead", e);
    return [];
  });
  done.forEach((d, i) => placementsDone.set(unread[i], d === true));
}

export function placementChecked(id: string, resets: boolean) {
  if (resets) {
    resettingPlacements.add(id);
    placementsDone.delete(id);
    checkedNow.delete(id);
  } else {
    placementsDone.set(id, true);
    checkedNow.add(id);
  }
}

export function forgetPlacements() {
  placementsDone.clear();
  checkedNow.clear();
}

function readStates() {
  const now = orIfRefused(() => states(), (e) => {
    warnOnce("states", "Progress's states can't be read", e);
    return null;
  });
  if (now)
    known = [...now];
}

function poeCaught(fence: number): boolean | null {
  const fences = readFlag(flags.getArray, GAME.poes.fence);
  if (!fences)
    return null;
  const slot = fences.indexOf(fence);
  if (slot < 0)
    return false;
  const bottle = readFlag(flags.enumArray, GAME.poes.bottle)?.[slot];
  const sold = readFlag(flags.getArray, GAME.poes.sold)?.[slot];
  return (bottle !== undefined && bottle !== null && bottle !== GAME.poes.empty) || sold === 1;
}

function some(values: (boolean | null)[]): boolean | null {
  return values.includes(true) ? true : values.includes(null) ? null : false;
}

function every(values: (boolean | null)[]): boolean | null {
  return values.includes(false) ? false : values.includes(null) ? null : true;
}

function atLeast(n: number, values: (boolean | null)[]): boolean | null {
  const yes = values.filter((v) => v === true).length, maybe = values.filter((v) => v === null).length;
  return yes >= n ? true : yes + maybe < n ? false : null;
}

function truth(t: Test): boolean | null {
  if ("bool" in t)
    return (flagValue(t.bool) ?? t.d) !== 0;
  if ("min" in t)
    return (flagValue(t.min) ?? t.d) >= t.n;
  if ("step" in t)
    return t.of.includes(readFlag(flags.enumValue, t.step) ?? t.d);
  if ("key" in t)
    return placementDone(t.key);
  if ("at" in t)
    return false;
  if ("poe" in t)
    return poeCaught(t.poe);
  if ("line" in t)
    return lineState(t.line);
  if ("exp" in t)
    return ruleValue(t.exp);
  if ("not" in t) {
    const inner = truth(t.not);
    return inner === null ? null : !inner;
  }
  if ("any" in t)
    return some(t.any.map(truth));
  if ("all" in t)
    return every(t.all.map(truth));
  return atLeast(t.count, t.of.map(truth));
}

function catalogueState(id: string): State | null {
  const i = position.get(id);
  return i === undefined ? null : known[i] ?? null;
}

export function lineState(id: string): boolean | null {
  const r = rowOf(id);
  if (r)
    return isDone(r);
  const own = LINES[id];
  if (own)
    return own.test ? truth(own.test) : false;
  const now = catalogueState(id);
  return now === null ? null : now === "done";
}

export function isDone(r: Row): boolean {
  if (r.members)
    return r.members.every((id) => {
      const member = rowOf(id);
      return !!member && isDone(member);
    });
  if (r.catalogue)
    return catalogueState(r.id) === "done" || (r.placements ?? []).some((p) => checkedNow.has(p));
  const test = LINES[r.id]?.test;
  return test ? truth(test) === true : false;
}

function keys(t: Test | undefined): string[] {
  if (!t)
    return [];
  if ("key" in t)
    return [t.key];
  if ("any" in t)
    return t.any.flatMap(keys);
  if ("count" in t)
    return t.of.flatMap(keys);
  return [];
}

export function keysOf(r: Row): string[] {
  return r.members ? r.members.flatMap((id) => {
    const member = rowOf(id);
    return member ? keysOf(member) : [];
  }) : keys(LINES[r.id]?.test);
}

function counts(t: Test | undefined): boolean {
  if (!t || "at" in t)
    return false;
  return "any" in t ? t.any.some(counts) : true;
}

export function canBeDone(r: Row): boolean {
  if (r.members)
    return r.members.every((id) => {
      const member = rowOf(id);
      return !!member && canBeDone(member);
    });
  return !!r.catalogue || counts(LINES[r.id]?.test);
}

function needsMet(r: Row): boolean | null {
  if (r.catalogue) {
    const now = catalogueState(r.id);
    return now === null ? null : now !== "locked";
  }
  const needs = LINES[r.id]?.needs;
  return needs ? truth(needs) : true;
}

function needsOf(r: Row): Test | undefined {
  if (!r.catalogue)
    return LINES[r.id]?.needs;
  const paths = catalogueNeeds.get(r.id) ?? [];
  try {
    return parseNeeds(paths.map((path) => path.map((either) => either.join("/")).join(";")).join("|"));
  } catch (e) {
    warnOnce(`needs:${r.id}`, `what ${r.id} needs can't be read`, e);
    return undefined;
  }
}

function unmet(t: Test): Test[] {
  if (truth(t) !== false)
    return [];
  if ("all" in t)
    return t.all.flatMap(unmet);
  if ("any" in t && t.any.some((path) => "all" in path))
    return t.any.map(unmet).reduce((least, path) => (path.length < least.length ? path : least));
  return [t];
}

export function lacking(r: Row): Test[] {
  const needs = needsOf(r);
  return needs ? unmet(needs) : [];
}

function isDaytime(hours: number | null): boolean {
  return typeof hours === "number" && hours >= DAY_STARTS_AT && hours < NIGHT_STARTS_AT;
}

export function blocked(r: Row): Block | null {
  const now = state(), block: Block = {};
  if (r.kind !== "place" && onlyOtherAge(r, now.age))
    block.age = r.age;
  if (r.night && isDaytime(now.timeOfDay))
    block.night = true;
  if (needsMet(r) === false)
    block.needs = true;
  return block.age || block.night || block.needs ? block : null;
}

export const catalogueLines = catalogue();

catalogueLines.then((lines) => {
  lines.forEach((line, i) => {
    position.set(line.id, i);
    catalogueNeeds.set(line.id, line.needs);
  });
  readStates();
  statesChanged.emit();
}, (e: unknown) => warn("Progress's catalogue can't be read: its lines are never ticked", e));

changed.on((e) => {
  for (const line of e.lines) {
    const i = position.get(line.id);
    if (i !== undefined)
      known[i] = line.state;
  }
  statesChanged.emit();
});

mapLoaded.on(() => {
  if (known.length)
    return;
  readStates();
  statesChanged.emit();
});

save.loaded.on(() => {
  known = [];
  readStates();
});
