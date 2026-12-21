import type { Age, GameState } from "longshot";
import { state as cameraState } from "longshot/camera";
import { cached } from "./cached.ts";
import { ARROW_SHEET, levelKey, levelName, PAGES, row as rowOf, type Row, whenData } from "./data.ts";
import { describe } from "./describe.ts";
import type { Picture } from "./pictures.tsx";
import { pageOn } from "./map-screens.ts";
import { onPins, type Pin } from "./pins.ts";
import { RISE_KEPT_M, RISE_SHOWN_M } from "./rise.ts";
import { areaNameOf } from "./names.ts";
import { textOrEmpty } from "./texts.ts";
import { spotOf } from "./things.ts";

type Position = { x: number; y: number; z: number };
export type Guide = { arrow: number; words: string; showsArea: boolean; distance: number; rise: number;
  riseWords: string };
export type Info = Picture & { key: string; page: string; title: string; world: number[] | null; level: string;
  row?: Row; arriveWithin: number; away: Guide };
type LevelForm = { ours: string; base: string; age: Age | null };

const DIRECTIONS = ARROW_SHEET.directions;
export const NO_ARROW = -1, HERE_CELL = DIRECTIONS;
const ARRIVE_AT_SPOT_M = 5;
const ARRIVE_AT_PLACE_M = 10;
const HERE_M = 3;
const PAGE_CHECK_FRAMES = 10;
export const NO_GUIDE: Guide = { arrow: NO_ARROW, words: "", showsArea: false, distance: Infinity, rise: 0,
  riseWords: "" };
let levelsOfSeveralPages = new Set<string | undefined>();
whenData(() => {
  levelsOfSeveralPages = new Set(Object.values(PAGES).map((g) => g.lv)
    .filter((lv, j, all) => lv && all.indexOf(lv) !== j));
});

const info = new Map<string, Info>();
const risen = new Set<string>();
const metresTexts = new Map<number, string>();
const levelForms = new Map<string, LevelForm>();
let lastMap: string | null = null, lastMapLevel = "";
let linkPage = "", linkPageAt = -PAGE_CHECK_FRAMES;

export const hasHeight = (world: number[]) => !Number.isNaN(world[1]);
const ageless = (level: string) => levelKey(level).replace(/_(child|adult)$/, "");

function levelOf(p: Pin, row: Row | undefined): string {
  const pageLevel = PAGES[p.page]?.lv;
  if (row?.spots?.[p.page])
    return pageLevel ?? p.page;
  const sameLevelAsPage = !!pageLevel && ageless(pageLevel) === ageless(row?.lv ?? "");
  return row?.lv && !sameLevelAsPage ? row.lv : pageLevel ?? row?.lv ?? p.page;
}

export const hasInfo = (p: Pin) => info.has(p.key);

export function infoOf(p: Pin): Info {
  return cached(info, p.key, () => {
    const first = describe(p.row, p.page)[0];
    const row = rowOf(p.row);
    const xz = spotOf(p.page, p.row)?.xz;
    const here = row?.spots?.[p.page];
    const world = here ?? row?.w ?? (xz ? [xz[0], NaN, xz[1]] : null);
    return { key: p.key, page: p.page, title: first?.text ?? "?", pic: first?.pic, icon: first?.icon, img: first?.img,
      map: first?.map, world, level: levelOf(p, row), row,
      arriveWithin: here || row?.w ? ARRIVE_AT_SPOT_M : ARRIVE_AT_PLACE_M,
      away: { ...NO_GUIDE, words: areaNameOf(p.page), showsArea: true } };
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

function arrowCellTowards(me: Position, w: number[]): number {
  const camera = cameraState();
  if (!camera)
    return NO_ARROW;
  const aheadX = camera.target.x - camera.position.x, aheadZ = camera.target.z - camera.position.z;
  const x = w[0] - me.x, z = w[2] - me.z;
  const clockwiseFromAhead = Math.atan2(z * aheadX - x * aheadZ, x * aheadX + z * aheadZ);
  return ((Math.round(clockwiseFromAhead / (2 * Math.PI / DIRECTIONS)) % DIRECTIONS) + DIRECTIONS) % DIRECTIONS;
}

export function guide(i: Info, st: GameState, me: Position | undefined): Guide {
  if (!i.world || !inLevel(i.level, st))
    return i.away;
  if (!me)
    return NO_GUIDE;
  const w = i.world;
  const y = hasHeight(w) ? w[1] : me.y;
  const distance = Math.hypot(w[0] - me.x, y - me.y, w[2] - me.z);
  const arrow = distance >= HERE_M ? arrowCellTowards(me, w) : HERE_CELL;
  const rise = hasHeight(w) ? riseOf(i.key, Math.round(w[1] - me.y)) : 0;
  return { arrow, words: metres(Math.round(distance)), showsArea: false, distance, rise,
    riseWords: rise ? metres(Math.abs(rise)) : "" };
}

function riseOf(key: string, up: number): number {
  const shown = Math.abs(up) >= (risen.has(key) ? RISE_KEPT_M : RISE_SHOWN_M);
  if (shown)
    risen.add(key);
  else
    risen.delete(key);
  return shown ? up : 0;
}

function pageNow(n: number): string {
  if (n - linkPageAt >= PAGE_CHECK_FRAMES) {
    linkPageAt = n;
    linkPage = pageOn("minimap");
  }
  return linkPage;
}

export function inZone(i: Info, st: GameState, n: number): boolean | null {
  if (!inLevel(i.level, st))
    return false;
  if (!levelsOfSeveralPages.has(i.level))
    return true;
  const page = pageNow(n);
  return page ? page === i.page : null;
}

onPins(() => {
  info.clear();
  risen.clear();
});
