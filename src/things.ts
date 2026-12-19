import type { GameIcon, GameIconKind } from "longshot";
import { cached } from "./cached.ts";
import { type KindName, PAGES, type PageMark, placementIndex, row as rowOf, rowsAt, type Row,
  whenData } from "./data.ts";
import { aloneInAFrame } from "./frames.ts";

export type Spot = { xz: [number, number]; floor: number | undefined };
export type Thing = Spot & { row: Row };

export const onFloor = (floor: number | undefined): { floor?: number } => (floor === undefined ? {} : { floor });

const ICON_ROWS: Partial<Record<GameIconKind, readonly KindName[]>> = { chest: ["chest"], skull: ["skull"],
  heart: ["heart", "container"], facility: ["place"] };
const things = new Map<string, readonly Thing[]>(), collected = new Map<string, readonly Thing[]>();
whenData(() => {
  things.clear();
  collected.clear();
  aloneInAFrame(placementIndex);
});

const withRows = (marks: readonly PageMark[] | undefined): readonly Thing[] =>
  (marks ?? []).flatMap(([id, x, z, floor]) => {
    const r = rowOf(id);
    return r ? [{ row: r, xz: [x, z] as [number, number], floor }] : [];
  });

export function thingsOn(page: string): readonly Thing[] {
  return cached(things, page, () => withRows(PAGES[page]?.things));
}

export function collectedOn(page: string): readonly Thing[] {
  return cached(collected, page, () => withRows(PAGES[page]?.collect));
}

export function spotOf(page: string, id: string): Thing | null {
  const isIt = (t: Thing) => t.row.id === id;
  return thingsOn(page).find(isIt) ?? collectedOn(page).find(isIt) ?? null;
}

export const gameIconRow = (g: GameIcon): Row | undefined =>
  (g.placement ? rowsAt(g.placement).find((r) => ICON_ROWS[g.kind]?.includes(r.kind)) : undefined);
