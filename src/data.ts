import type { Age } from "longshot";
import arrow from "../data/arrow.json" with { type: "json" };
import codePatches from "../data/code-patches.json" with { type: "json" };
import icons from "../data/icons.json" with { type: "json" };
import names from "../data/names.json" with { type: "json" };
import navi from "../data/navi.json" with { type: "json" };
import pages from "../data/pages.json" with { type: "json" };
import rules from "../data/rules.json" with { type: "json" };
import { cached } from "./cached.ts";
import type { OptionId } from "./option-list.ts";

type KindName = "skull" | "heart" | "chest" | "grotto" | "scrub" | "cow" | "gossip" | "bean" | "poe" | "song" |
  "warp" | "container" | "thought" | "silver" | "gift" | "place";
export type Collectible = "skull" | "heart";
type ItemPicture = [id: string, file: string];
type Kind = {
  done?: 1;
  item?: ItemPicture;
  doneItem?: ItemPicture;
  pic?: string;
  setting?: OptionId;
  fill?: number;
};
type Cat = "fairy" | "shop" | "minigame" | "other";
type ShopItem = { item: string; name: string; pic?: string; sold?: boolean };
export type Version = { pages: string[]; when?: string; not?: boolean; exp?: boolean; items: ShopItem[] };
export type Prize = { pic?: string; note?: string; item?: string; rec?: string; flag?: string;
  atLeast?: number; stock?: 1; mask?: string; exp?: 1; fewest?: 1;
  or?: { item: string; pic?: string; flags: string[]; all?: 1 } };
export type Rec = {
  id: string;
  kind: KindName;
  placement?: string;
  flag?: string;
  opened?: string;
  cat?: Cat;
  shop?: Version[];
  drop?: string;
  pic?: string;
  where?: string;
  grave?: 1;
  prizes?: Prize[];
  bottle?: { flags: string[]; prizes: Prize[] };
  talk?: string;
  fewest?: 1;
  instead?: { has: string; item: string; pic?: string };
  counts?: Record<string, number>;
  scrubs?: { rec: string; pages?: string[] }[];
  song?: number;
  usable?: string;
  who?: 1;
  age?: number;
  ix?: number;
  members?: string[];
  w?: number[];
  lv?: string;
  night?: 1;
  needs?: string;
  tb?: 1;
};
type CollectSpot = [id: string, x: number, z: number, floor?: number];
export type Page = { list: string[]; floors: string[][]; pos?: number[][]; collect?: CollectSpot[];
  rg?: number; lv?: string; ys?: number[]; chests?: [id: string, x: number, z: number, floor?: number][]; boss?: string;
  ticks?: number[]; badges?: [heart: string, slot: number, inRow: number][]; compass?: string };
export type Need = { name?: string; key?: string; in?: string[]; any?: Need[]; sum?: string[]; gte?: number };
type NameSection = { file: string; labels: Record<string, string> };
export type PlaceEntry = { type: string; foundFlag: string };

export const NOTE_KEYS = new Set<string>(icons.noteKeys);
export const WORD: string = icons.word;
export const ICON_TABLE = codePatches.table;
export const TOTALS_SWITCH: number = codePatches.totalsSwitch;
export const MAP_OBJECT = codePatches.map;
export const SWITCH_BITS = codePatches.switchBits;
export const NAVI_VOICE = codePatches.navi;
export const ARROW_SHEET = arrow;
export const NAVI = navi;
export const POINTER = icons.pointer;
export const AGES = icons.ages;
export const KINDS = icons.kinds as unknown as Record<KindName, Kind>;
export const CATEGORIES = icons.categories as Record<Cat, OptionId>;
export const RECORDS = icons.records as unknown as Rec[];
export const PAGES = pages as unknown as Record<string, Page>;
export const NEED_ITEMS = rules.items as Record<string, Need>;
export const NEED_NUMBERS = rules.numbers as Record<string, Need>;
export const NEED_MACROS: Record<string, string> = rules.macros;
export const NAME_SECTIONS = names as Record<string, NameSection>;

const DONE_ICON_SUFFIX = "d";
const byId = new Map(RECORDS.map((r) => [r.id, r]));

export function record(id: string): Rec | undefined {
  return byId.get(id) ?? (id.endsWith(DONE_ICON_SUFFIX) ? byId.get(id.slice(0, -DONE_ICON_SUFFIX.length)) : undefined);
}

export const isCollectible = (kind: string): kind is Collectible => kind === "skull" || kind === "heart";

const GAME_PLACE_PREFIX = "g", GAME_PLACE_SEPARATOR = "|";
const placeByFoundFlag = new Map(RECORDS.flatMap((r) => (r.kind === "place" && r.flag ? [[r.flag, r] as const] : [])));

export function parsePlaceEntry(entry: string): PlaceEntry | null {
  if (!entry.startsWith(GAME_PLACE_PREFIX))
    return null;
  const [type, foundFlag = ""] = entry.slice(GAME_PLACE_PREFIX.length).split(GAME_PLACE_SEPARATOR);
  return { type, foundFlag };
}

export function entryRecord(entry: string): Rec | undefined {
  const place = parsePlaceEntry(entry);
  return place ? placeByFoundFlag.get(place.foundFlag) : record(entry);
}

export function isTickSlot(page: string, slot: number): boolean {
  return !!PAGES[page]?.ticks?.includes(slot);
}

const DUNGEON_OWN_ICON = `${GAME_PLACE_PREFIX}0${GAME_PLACE_SEPARATOR}`;
const lists = new Map<string, string[]>();

function pageList(page: string): string[] {
  const pg = PAGES[page];
  return pg?.floors.length ? pg.floors.flatMap((f) => f.filter((e) => !e.startsWith(DUNGEON_OWN_ICON)))
    : pg?.list ?? [];
}

export function listFor(page: string): string[] {
  return cached(lists, page, pageList);
}

const plainEntries = new Map<string, Map<string, string>>();

function pagePlainEntries(page: string): Map<string, string> {
  const firstOfRecord = new Map<string, string>(), plain = new Map<string, string>();
  for (const e of listFor(page)) {
    const id = entryRecord(e)?.id;
    if (id !== undefined)
      plain.set(e, cached(firstOfRecord, id, () => e));
  }
  return plain;
}

export function plainEntry(page: string, entry: string): string {
  return cached(plainEntries, page, pagePlainEntries).get(entry) ?? entry;
}

export function entryPlace(page: string, entry: string): number[] | null {
  const pg = PAGES[page];
  const i = listFor(page).indexOf(entry);
  if (pg?.pos && i >= 0 && pg.pos[i])
    return pg.pos[i];
  const c = pg?.collect?.find((x) => x[0] === entry);
  if (c)
    return [c[1], c[2]];
  const k = pg?.chests?.find((x) => x[0] === entry);
  return k ? [k[1], k[2]] : null;
}

export function onPage(page: string, entry: string): boolean {
  return entryPlace(page, entry) !== null;
}

export function floorAt(ys: number[], y: number): number {
  return ys.reduce((f, h, j) => (h <= y ? j : f), 0);
}

export const levelKey = (level: string) => level.toLowerCase();

export function levelName(map: string | null): string {
  return levelKey(map ?? "").replace(/_(static|dynamic)$/, "");
}

export function onlyOtherAge(r: Rec, age: Age | null): r is Rec & { age: number } {
  return (r.age === AGES.young && age === "adult") || (r.age === AGES.adult && age === "child");
}

export function hasDone(kind: KindName): boolean {
  return KINDS[kind].done !== undefined;
}

const GAME_PICTURE_FILL = 0.85;
const itemPictureName = (item: ItemPicture) => `Item_${WORD}_${item[0]}`;
export const OWN_SCALE = new Map(Object.values(KINDS).flatMap((k) => (k.item && k.fill
  ? [[itemPictureName(k.item), Math.max(1, GAME_PICTURE_FILL / k.fill)] as const] : [])));

const isKind = (kind: string): kind is KindName => Object.hasOwn(KINDS, kind);

export function picture(kind: string): string | undefined {
  const k = isKind(kind) ? KINDS[kind] : undefined;
  return k?.pic ?? (k?.item ? itemPictureName(k.item) : undefined);
}
