import { LongshotError, type GameMode } from "longshot";
import { flags, state } from "longshot/game";
import { record, type Prize, type Rec } from "./data.ts";
import { warnOnce } from "./log.ts";

const DONE_BY_PRIZES = new Set(["place", "gift", "grotto"]);
const unreadable = new Set<string>();
const placementsDone = new Map<string, boolean>();
const resettingPlacements = new Set<string>();
let placementsRead = 0;

export function inPlay(mode: GameMode): boolean {
  return mode === "play" || mode === "paused";
}

function readFlag<T>(read: (name: string) => T, name: string): T | null {
  if (unreadable.has(name))
    return null;
  try {
    return read(name);
  } catch (e) {
    if (!(e instanceof LongshotError))
      throw e;
    if (inPlay(state().mode))
      unreadable.add(name);
    warnOnce(`flag:${name}`, `the game's flag ${name} can't be read`, e);
    return null;
  }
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

function placementDone(id: string): boolean {
  let done = placementsDone.get(id);
  if (done === undefined) {
    placementsRead++;
    done = readFlag(flags.placement, id) === true;
    if (inPlay(state().mode) && !resettingPlacements.has(id))
      placementsDone.set(id, done);
  }
  return done;
}

export function placementChecked(id: string, resets: boolean) {
  if (resets) {
    resettingPlacements.add(id);
    placementsDone.delete(id);
  } else {
    placementsDone.set(id, true);
  }
}

export function forgetPlacements() {
  placementsDone.clear();
}

export function placementReads(): number {
  return placementsRead;
}

function allDone(ids: string[], done: (r: Rec) => boolean): boolean {
  return ids.every((id) => {
    const r = record(id);
    return !!r && done(r);
  });
}

export function isDone(r: Rec): boolean {
  if (DONE_BY_PRIZES.has(r.kind))
    return prizesDone(r);
  if (r.members)
    return allDone(r.members, isDone);
  if (r.flag)
    return gameFlag(r.flag);
  const opened = r.opened ? flagSet(r.opened) : null;
  if (opened !== null)
    return opened;
  return r.placement ? placementDone(r.placement) : false;
}

export function prizeDone(p: Prize): boolean | null {
  if (p.rec) {
    const r = record(p.rec);
    return r ? isDone(r) : null;
  }
  if (!p.flag)
    return null;
  return p.exp ? gameRule(p.flag) : p.atLeast ? (flagValue(p.flag) ?? 0) >= p.atLeast : gameFlag(p.flag);
}

export function counted(p: Prize): boolean {
  return !!(p.rec || p.flag);
}

function prizesDone(r: Rec): boolean {
  const states = (r.prizes ?? []).filter(counted).map(prizeDone);
  return states.length > 0 && states.every(Boolean);
}

export function canBeDone(r: Rec): boolean {
  if (DONE_BY_PRIZES.has(r.kind))
    return (r.prizes ?? []).some(counted);
  if (r.members)
    return allDone(r.members, canBeDone);
  return r.kind !== "scrub" && !!(r.flag || r.opened || r.placement);
}
