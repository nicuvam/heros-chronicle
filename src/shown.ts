import type { MapKind, MapShow } from "longshot";
import { state } from "longshot/game";
import { CATEGORIES, isCollectible, KINDS, onlyOtherAge, PAGES, type Collectible, type Row } from "./data.ts";
import { masterOn } from "./master.ts";
import { ALL, GAME, LEFT, MINI_GAME, MINI_LEFT, MINI_OFF, MINI_PINNED, MINI_SAME, NONE,
  type OptionId } from "./option-list.ts";
import { choiceOf, isOn, modeOf } from "./options.ts";
import { canBeDone, gameFlag, isDone } from "./status.ts";
import { thingsOn } from "./things.ts";

type Icons = [plain: number, done: number];
export type Seen = { page: string };

const bit = (on: boolean): number => (on ? 1 : 0);
const shows = ([plain, done]: Icons) => plain === 1 || done === 1;

export function hiddenAsOtherAge(r: Row): boolean {
  if (!isOn("this_age") || r.kind === "bean" || r.kind === "place" || !r.age)
    return false;
  return onlyOtherAge(r, state().age);
}

const foundByGame = (place: Row) => !place.found || gameFlag(place.found);

export const settingOf = (r: Row): OptionId | undefined =>
  (r.kind === "place" ? (r.cat ? CATEGORIES[r.cat] : undefined) : KINDS[r.kind].setting);

const modeFor = (r: Row, otherwise: number) => {
  const setting = settingOf(r);
  return masterOn() && setting ? modeOf(setting) : otherwise;
};

function scrubIcons(r: Row, m: number): Icons {
  const sellsOnce = canBeDone(r), unsold = sellsOnce && !isDone(r);
  return m === LEFT ? [bit(unsold), 0] : [bit(unsold || !sellsOnce), bit(sellsOnce && !unsold)];
}

function iconsAtAnyAge(r: Row): Icons {
  const m = modeFor(r, NONE);
  if (m === NONE || m === GAME)
    return [0, 0];
  if (r.kind === "scrub")
    return scrubIcons(r, m);
  const done = isDone(r);
  if (m === LEFT)
    return [bit(canBeDone(r) && !done), 0];
  return [bit(!done), bit(done)];
}

const iconValues = (r: Row): Icons => (hiddenAsOtherAge(r) ? [0, 0] : iconsAtAnyAge(r));

export function minimapMode(): number {
  return masterOn() ? choiceOf("minimap") : MINI_GAME;
}

function onMinimap([plain, done]: Icons, pinned: boolean): Icons {
  switch (minimapMode()) {
    case MINI_SAME:
      return [plain, done];
    case MINI_GAME:
      return [0, 0];
    case MINI_LEFT:
      return [plain, 0];
    case MINI_PINNED:
      return pinned ? [plain, done] : [0, 0];
    default:
      return [0, 0];
  }
}

export function gameTicksShown(kind: Collectible): boolean {
  const setting = KINDS[kind].setting;
  const m = setting ? modeOf(setting) : ALL;
  return !masterOn() || m === ALL || m === GAME;
}

const gameChests = () => !masterOn() || choiceOf("chests") === GAME;
const badgeOn = (page: string, id: string) => !!PAGES[page]?.badges?.includes(id);

function mapAndCompassHeld(page: string): boolean {
  const pg = PAGES[page];
  return !!pg?.compass && !!pg.dungeonMap && gameFlag(pg.compass) && gameFlag(pg.dungeonMap);
}

export function chestsOfGame(on: MapKind): boolean {
  if (!gameChests())
    return on === "minimap" && minimapMode() === MINI_GAME;
  return on === "pause" || minimapMode() !== MINI_OFF;
}

export function chestsHiddenOn(on: MapKind, page: string, pinned: ReadonlySet<string>): string[] {
  const m = minimapMode();
  if (on === "pause" || !gameChests() || (m !== MINI_LEFT && m !== MINI_PINNED))
    return [];
  const chests = thingsOn(page).flatMap((t) => (t.row.kind === "chest" && t.row.tb ? [t.row] : []));
  return chests.filter((r) => !shows(onMinimap(isDone(r) ? [0, 1] : [1, 0], pinned.has(r.id))))
    .flatMap((r) => r.placements ?? []);
}

export function placeShow(on: MapKind, place: Row, pinned: boolean): MapShow {
  const m = modeFor(place, GAME), mini = on === "pause" ? MINI_SAME : minimapMode();
  if (mini === MINI_GAME || (m === GAME && mini === MINI_SAME))
    return "game";
  const left = canBeDone(place) && !isDone(place);
  const kept = mini === MINI_SAME || (mini === MINI_LEFT ? left : mini === MINI_PINNED && pinned);
  if (m === GAME)
    return kept ? "game" : "never";
  return kept && (m === ALL || (m === LEFT && left)) ? "always" : "never";
}

function chestShown(on: MapKind, r: Row, pinned: boolean): Icons {
  if (chestsOfGame(on))
    return [0, 0];
  const map = iconValues(r);
  return on === "pause" ? map : onMinimap(map, pinned);
}

function collectibleShown(on: MapKind, r: Row & { kind: Collectible }, seen: Seen, pinned: boolean): Icons {
  const map = iconValues(r);
  if (on === "pause")
    return [map[0], 0];
  const m = minimapMode();
  const ticked = (m === MINI_SAME || (m === MINI_PINNED && pinned)) && gameTicksShown(r.kind) &&
    !badgeOn(seen.page, r.id) && isDone(r);
  return [onMinimap(map, pinned)[0], bit(ticked)];
}

function placeTicked(on: MapKind, place: Row, pinned: boolean): Icons {
  return [0, bit(modeFor(place, GAME) === ALL && isDone(place) && placeShow(on, place, pinned) === "always")];
}

export function shownOn(on: MapKind, r: Row, seen: Seen, pinned: boolean): Icons {
  if (r.kind === "chest")
    return chestShown(on, r, pinned);
  if (isCollectible(r.kind))
    return collectibleShown(on, r as Row & { kind: Collectible }, seen, pinned);
  if (r.kind === "place")
    return placeTicked(on, r, pinned);
  const map = iconValues(r);
  return on === "pause" ? map : onMinimap(map, pinned);
}

export function onMap(r: Row | undefined, page: string): boolean {
  if (!masterOn())
    return false;
  if (!r)
    return true;
  if (isCollectible(r.kind) && isDone(r) && gameTicksShown(r.kind))
    return true;
  if (badgeOn(page, r.id) && isDone(r))
    return true;
  if (r.kind === "chest" && r.tb && gameChests())
    return mapAndCompassHeld(page);
  if (r.kind === "place")
    return modeFor(r, GAME) === GAME ? foundByGame(r) : placeShow("pause", r, true) === "always";
  return shows(iconsAtAnyAge(r));
}
