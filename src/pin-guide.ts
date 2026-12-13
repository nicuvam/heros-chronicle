import type { Age, GameState } from "longshot";
import { project } from "longshot/ui";
import { cached } from "./cached.ts";
import { ARROW_SHEET, entryPlace, entryRecord, floorAt, levelKey, levelName, PAGES, type Rec } from "./data.ts";
import { describe } from "./describe.ts";
import { hudSize } from "./hud.ts";
import type { Picture } from "./pictures.tsx";
import { onPins, type Pin } from "./pins.ts";
import { minimapNow } from "./screens.ts";
import { textOrEmpty } from "./texts.ts";

type Position = { x: number; y: number; z: number };
export type Guide = { arrow: number; words: string; showsArea: boolean; distance: number; floorDelta: number };
export type Info = Picture & { key: string; page: string; title: string; world: number[] | null; level: string;
  rec?: Rec; arriveWithin: number; away: Guide };
type LevelForm = { ours: string; base: string; age: Age | null };

const DIRECTIONS = ARROW_SHEET.directions;
export const NO_ARROW = -1, HERE_CELL = DIRECTIONS;
const ARRIVE_AT_SPOT_M = 5;
const ARRIVE_AT_PLACE_M = 10;
const HERE_M = 3;
const ARROW_AIM_RISE_M = 1;
const PAGE_CHECK_FRAMES = 10;
export const NO_GUIDE: Guide = { arrow: NO_ARROW, words: "", showsArea: false, distance: Infinity, floorDelta: 0 };
const LEVELS_OF_SEVERAL_PAGES = new Set(Object.values(PAGES).map((g) => g.lv)
  .filter((lv, j, all) => lv && all.indexOf(lv) !== j));

const info = new Map<string, Info>();
const metresTexts = new Map<number, string>();
const levelForms = new Map<string, LevelForm>();
let lastMap: string | null = null, lastMapLevel = "";
let linkPage = "", linkPageAt = -PAGE_CHECK_FRAMES;

export const hasHeight = (world: number[]) => !Number.isNaN(world[1]);
const ageless = (level: string) => levelKey(level).replace(/_(child|adult)$/, "");

function levelOf(p: Pin, rec: Rec | undefined): string {
  const pageLevel = PAGES[p.page]?.lv;
  const sameLevelAsPage = !!pageLevel && ageless(pageLevel) === ageless(rec?.lv ?? "");
  return rec?.lv && !sameLevelAsPage ? rec.lv : pageLevel ?? rec?.lv ?? p.page;
}

export function infoOf(p: Pin): Info {
  return cached(info, p.key, () => {
    const first = describe(p.entry, p.page)[0];
    const rec = entryRecord(p.entry);
    const xz = entryPlace(p.page, p.entry);
    const rg = PAGES[p.page]?.rg;
    return { key: p.key, page: p.page, title: first?.text ?? "?", pic: first?.pic, icon: first?.icon, img: first?.img,
      world: rec?.w ?? (xz ? [xz[0], NaN, xz[1]] : null), level: levelOf(p, rec), rec,
      arriveWithin: rec?.w ? ARRIVE_AT_SPOT_M : ARRIVE_AT_PLACE_M,
      away: { ...NO_GUIDE, words: rg !== undefined ? textOrEmpty(`map.regions.${rg}`) : "", showsArea: true } };
  });
}

export function forgetTexts() {
  info.clear();
  metresTexts.clear();
}

function formOf(level: string): LevelForm {
  const ours = levelKey(level);
  const age = ours.endsWith("_child") ? "child" : ours.endsWith("_adult") ? "adult" : null;
  return { ours, base: ageless(ours), age };
}

const levelForm = (level: string) => cached(levelForms, level, formOf);

function inLevel(level: string, st: GameState): boolean {
  if (st.map !== lastMap) {
    lastMap = st.map;
    lastMapLevel = levelName(st.map);
  }
  const f = levelForm(level);
  if (lastMapLevel === f.ours)
    return true;
  if (lastMapLevel !== f.base && !lastMapLevel.startsWith(`${f.base}_`))
    return false;
  return f.age === null || st.age === f.age || lastMapLevel.endsWith(f.age);
}

const metresText = (n: number) => textOrEmpty("map.metres", { n: `${n}` });
const metres = (n: number) => cached(metresTexts, n, metresText);

function arrowCellTowards(at: { x: number; y: number } | null): number {
  if (!at)
    return NO_ARROW;
  const clockwiseFromUp = Math.atan2(at.x - hudSize.width / 2, -(at.y - hudSize.height / 2));
  return ((Math.round(clockwiseFromUp / (2 * Math.PI / DIRECTIONS)) % DIRECTIONS) + DIRECTIONS) % DIRECTIONS;
}

export function guide(i: Info, st: GameState, me: Position | undefined): Guide {
  if (!i.world || !inLevel(i.level, st))
    return i.away;
  if (!me)
    return NO_GUIDE;
  const w = i.world;
  const y = hasHeight(w) ? w[1] : me.y;
  const distance = Math.hypot(w[0] - me.x, y - me.y, w[2] - me.z);
  const arrow = distance >= HERE_M
    ? arrowCellTowards(project({ x: w[0], y: y + ARROW_AIM_RISE_M, z: w[2] })) : HERE_CELL;
  const ys = PAGES[i.page]?.ys;
  const floorDelta = ys && hasHeight(w) ? Math.sign(floorAt(ys, w[1]) - floorAt(ys, me.y)) : 0;
  return { arrow, words: metres(Math.round(distance)), showsArea: false, distance, floorDelta };
}

function pageNow(n: number): string {
  if (n - linkPageAt >= PAGE_CHECK_FRAMES) {
    linkPageAt = n;
    linkPage = minimapNow()?.page ?? "";
  }
  return linkPage;
}

export function inZone(i: Info, st: GameState, n: number): boolean | null {
  if (!inLevel(i.level, st))
    return false;
  if (!LEVELS_OF_SEVERAL_PAGES.has(i.level))
    return true;
  const page = pageNow(n);
  return page ? page === i.page : null;
}

onPins(() => info.clear());
