import { state } from "longshot/game";
import { CATEGORIES, isCollectible, KINDS, onlyOtherAge, PAGES, type Collectible, type Rec } from "./data.ts";
import { masterOn } from "./master.ts";
import { ALL, GAME, LEFT, MINI_GAME, MINI_LEFT, MINI_PINNED, MINI_SAME, NONE } from "./option-list.ts";
import { choiceOf, isOn, modeOf } from "./options.ts";
import { canBeDone, gameFlag, isDone, prizeDone } from "./status.ts";

type Icons = [plain: number, done: number];

const bit = (on: boolean): number => (on ? 1 : 0);
const shows = ([plain, done]: Icons) => plain === 1 || done === 1;

function hiddenAsOtherAge(r: Rec): boolean {
  if (!isOn("this_age") || r.kind === "bean" || r.kind === "place" || !r.age)
    return false;
  return onlyOtherAge(r, state().age);
}

function shownByGame(place: Rec): boolean {
  return !place.flag || gameFlag(place.flag);
}

function placeIcons(r: Rec): Icons {
  const m = masterOn() && r.cat ? modeOf(CATEGORIES[r.cat]) : GAME;
  const done = canBeDone(r) && isDone(r);
  const shown = m === ALL || (m === GAME && shownByGame(r)) || (m === LEFT && canBeDone(r) && !done);
  return [bit(shown), bit(shown && done && m !== GAME)];
}

function scrubIcons(r: Rec, m: number): Icons {
  const sellsOnce = (r.prizes ?? []).some((p) => p.flag);
  const unsold = (r.prizes ?? []).some((p) => p.flag && prizeDone(p) === false);
  return m === LEFT ? [bit(unsold), 0] : [bit(unsold || !sellsOnce), bit(sellsOnce && !unsold)];
}

export function iconValues(r: Rec): Icons {
  return hiddenAsOtherAge(r) ? [0, 0] : iconsAtAnyAge(r);
}

function iconsAtAnyAge(r: Rec): Icons {
  if (r.kind === "place")
    return placeIcons(r);
  const setting = KINDS[r.kind].setting;
  const m = masterOn() && setting ? modeOf(setting) : NONE;
  if (m === NONE || m === GAME)
    return [0, 0];
  if (r.kind === "scrub")
    return scrubIcons(r, m);
  const done = isDone(r);
  if (m === LEFT)
    return [bit(canBeDone(r) && !done), 0];
  return [bit(!done), bit(done)];
}

export function minimapMode(): number {
  return masterOn() ? choiceOf("minimap") : MINI_GAME;
}

export function onMinimap(r: Rec, [plain, done]: Icons, pinned: boolean): Icons {
  switch (minimapMode()) {
    case MINI_SAME:
      return [plain, done];
    case MINI_GAME:
      return [bit(r.kind === "place" && shownByGame(r)), 0];
    case MINI_LEFT:
      return [bit(!!plain && !(r.kind === "place" && isDone(r))), 0];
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

export function gameChests(): boolean {
  return !masterOn() || choiceOf("chests") === GAME;
}

export function gameChestIcons(rec: Rec, compass: boolean): Icons {
  if (!compass)
    return [0, 0];
  return isDone(rec) ? [0, 1] : [1, 0];
}

const badgeOn = (page: string, id: string) => !!PAGES[page]?.badges?.some(([heart]) => heart === id);

function compassHeld(page: string): boolean {
  const flag = PAGES[page]?.compass;
  return !!flag && gameFlag(flag);
}

export function onMap(rec: Rec | undefined, page: string): boolean {
  if (!masterOn())
    return false;
  if (!rec)
    return true;
  if (isCollectible(rec.kind) && isDone(rec) && gameTicksShown(rec.kind))
    return true;
  if (badgeOn(page, rec.id) && isDone(rec))
    return true;
  if (rec.kind === "chest" && rec.tb && gameChests())
    return shows(gameChestIcons(rec, compassHeld(page)));
  return shows(iconsAtAnyAge(rec));
}
