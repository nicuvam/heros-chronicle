export type KindName = "skull" | "heart" | "chest" | "grotto" | "scrub" | "cow" | "gossip" | "bean" | "poe" | "song" |
  "warp" | "container" | "thought" | "silver" | "gift" | "place";
export type Cat = "fairy" | "shop" | "minigame" | "other";
export type Spot = number[];

export type Test =
  | { bool: string; d: number }
  | { min: string; d: number; n: number }
  | { step: string; d: string; of: string[] }
  | { key: string }
  | { at: string }
  | { poe: number }
  | { line: string }
  | { exp: string }
  | { not: Test }
  | { any: Test[] }
  | { all: Test[] }
  | { count: number; of: Test[] };

export type Line = { test?: Test; needs?: Test };

export type Stock = { item: string; pic?: string; fewest?: 1;
  or?: { item: string; pic?: string; flags: string[]; all?: 1 } };
export type Ware = { item: string; name: string; pic?: string; price?: number;
  discounts?: [condition: string, price: number][]; comingUntil?: string; soldOutUntil?: string;
  stock?: { sold: string; most: number } };
export type Version = { pages: string[]; when?: string; not?: boolean; items: Ware[] };

export type Row = {
  id: string;
  kind: KindName;
  catalogue?: true;
  placements?: string[];
  prizes?: string[];
  age?: number;
  night?: 1;
  cat?: Cat;
  found?: string;
  icon?: number;
  where?: string;
  grave?: 1;
  talk?: string;
  usable?: string;
  song?: number;
  drop?: string;
  pic?: string;
  fewest?: 1;
  instead?: { has: string; item: string; pic?: string };
  who?: string;
  stock?: Stock[];
  bottle?: { flags: string[]; stock: Stock[] };
  shop?: Version[];
  counts?: Record<string, number>;
  scrubs?: { row: string; pages?: string[] }[];
  members?: string[];
  spots?: Record<string, number[]>;
  w?: number[];
  lv?: string;
  tb?: 1;
};

export type PageMark = [row: string, x: number, z: number, floor?: number];

export type Page = {
  things: PageMark[];
  collect?: PageMark[];
  badges?: string[];
  lv?: string;
  ys?: number[];
  low?: number;
  boss?: string;
  beside?: number[];
  compass?: string;
  dungeonMap?: string;
};

export type Model = { rows: Row[]; lines: Record<string, Line>; pages: Record<string, Page> };
