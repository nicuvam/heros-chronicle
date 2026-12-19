import layout from "../../data/layout.json" with { type: "json" };
import list from "../../data/rows.json" with { type: "json" };
import type { OptionId } from "../option-list.ts";
import type { Cat, KindName, Spot } from "./model.ts";

export type LayoutRules = {
  pausePx: number; groupPx: number; nudgePx: number; placePx: number; bossPx: number; nudgeEpsilonPx: number;
  sameSpot: number; nudges: number; rings: number; ringWays: number; largestBestSquare: number; badgePx: number[];
  badgeStepPx: number[]; squarePx: Record<string, number>; squares: Record<string, { at: string; by: number[] }>;
  bossIconAwayPx: number; containerBesideBossPx: number[]; areaMargin: number; areaExtra: Record<string, number[]>;
  offPage: number; warpAnchorNear: number; anchored: string[]; split: Record<string, string[]>; grouped: string[];
  atGameSpot: string[]; placeKinds: string[]; tallied: string[]; soldNear: number;
};
type GameNames = {
  pouch: string; npc: string; nameSuffix: string; rupee: string; drop: string; checkActor: string; substitute: string;
  roomIndex: string; shopItemIndex: string; stockItems: string[]; ware: string; opened: string; heartPiece: string;
  heartContainer: string; fenceId: string;
  poes: { fence: string; bottle: string; sold: string; empty: string }; compass: string[]; dungeonMap: string[];
};
type Sold = { item: string; fewest?: 1; or?: { item: string; flags: string[]; all?: 1 } };
type ShopVersion = { pages: string[]; when?: string; not?: boolean; exp?: boolean; keeper?: string;
  soldOut?: string[]; stock?: string[] };
export type RowExtras = {
  age?: number; night?: 1; cat?: Cat; where?: string; grave?: 1; talk?: string; usable?: string; song?: number;
  by?: Spot; drawn?: Spot; ownPage?: 1; found?: string; marks?: string[]; inside?: Record<string, string[]>;
  scrubs?: { row: string; pages?: string[] }[]; bottle?: { flags: string[]; ref: string }; sells?: Sold[];
  shop?: ShopVersion[];
};
type PrizeLook = { pic?: string; item?: string; mask?: string; stock?: 1 };
type Kind = { setting?: OptionId; done?: 1 };

export const BUILD: string = layout.build;
export const RULES = layout.layout as LayoutRules;
export const GAME = layout.game as GameNames;
export const KINDS = layout.kinds as Record<KindName, Kind>;
export const CATEGORIES = layout.categories as Record<Cat, OptionId>;
export const PLACE_ICONS: Readonly<Record<string, string>> = layout.placeIcons;
export const AGES = layout.ages;
export const BOSSES: Readonly<Record<string, string>> = layout.bosses;
export const COMPASS_OF: Readonly<Record<string, string>> = layout.compassOf;
export const EXTRAS = list.rows as Readonly<Record<string, RowExtras>>;
export const GROUPS: Readonly<Record<string, readonly string[]>> = list.groups;
export const PRIZE_LOOKS = list.prizes as Readonly<Record<string, PrizeLook>>;
