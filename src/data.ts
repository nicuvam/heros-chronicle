import type { Age } from "longshot";
import arrow from "../data/arrow.json" with { type: "json" };
import looks from "../data/looks.json" with { type: "json" };
import navi from "../data/navi.json" with { type: "json" };
import { cached } from "./cached.ts";
import type { KindName, Line, Model, Page, Row } from "./gamedata/model.ts";
import { AGES, KINDS } from "./gamedata/tables.ts";
import { signal } from "./signal.ts";

export type { KindName, PageMark, Row, Stock, Test, Version } from "./gamedata/model.ts";
export { CATEGORIES, KINDS } from "./gamedata/tables.ts";
export type Collectible = "skull" | "heart";
export type MapPicture = { game: string } | { file: string };
type GamePicture = { game: string; scale: readonly number[] };
export type Look = { icon: MapPicture; done?: MapPicture; tick?: number; scale: readonly number[]; fill?: number;
  games?: Readonly<Record<string, GamePicture>> };
type Looks = { kinds: Partial<Record<KindName, Look>>; tick: Look; placeTick: Look };

export const ARROW_SHEET = arrow;
export const NAVI = navi;
export const LOOKS = looks as Looks;
export let ROWS: readonly Row[] = [];
export let PAGES: Readonly<Record<string, Page>> = {};
export let LINES: Readonly<Record<string, Line>> = {};

const dataThere = signal();
let byId = new Map<string, Row>();
let byPlacement: Map<string, Row[]> | null = null;

export function useData(model: Model) {
  ROWS = model.rows;
  PAGES = model.pages;
  LINES = model.lines;
  byId = new Map(ROWS.map((r) => [r.id, r]));
  byPlacement = null;
  dataThere.emit();
}

export const hasData = () => ROWS.length > 0;

export function whenData(listener: () => void) {
  dataThere.on(listener);
  if (hasData())
    listener();
}

export const row = (id: string): Row | undefined => byId.get(id);

export function placementIndex(): ReadonlyMap<string, readonly Row[]> {
  if (!byPlacement) {
    byPlacement = new Map();
    for (const r of ROWS)
      for (const p of r.placements ?? [])
        cached(byPlacement, p, (): Row[] => []).push(r);
  }
  return byPlacement;
}

export const rowsAt = (placement: string): readonly Row[] => placementIndex().get(placement) ?? [];

export const isCollectible = (kind: string): kind is Collectible => kind === "skull" || kind === "heart";

export function floorAt(ys: number[], y: number): number {
  return ys.reduce((f, h, j) => (h <= y ? j : f), 0);
}

export const levelKey = (level: string) => level.toLowerCase();

export function levelName(map: string | null): string {
  return levelKey(map ?? "").replace(/_(static|dynamic)$/, "");
}

export function onlyOtherAge(r: Row, age: Age | null): r is Row & { age: number } {
  return (r.age === AGES.young && age === "adult") || (r.age === AGES.adult && age === "child");
}

export function hasDone(kind: KindName): boolean {
  return KINDS[kind].done !== undefined;
}

export const isKind = (kind: string): kind is KindName => Object.hasOwn(KINDS, kind);
