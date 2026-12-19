import type { Value } from "longshot";
import type { KindName, Line, Model, Page, Row } from "./model.ts";

export const ROW_KINDS: Readonly<Record<string, KindName>> = { chest: "chest", skulltula: "skull", heart: "heart",
  bean: "bean" };

export type CatalogueRow = { id: string; kind: string; placements: string[]; heartFlag?: string };
export type Built = { model: Model; complete: boolean };
export type Stage = "pages" | "reads" | "labels" | "layout" | "delivery";

export type ToBuilder =
  | { build: CatalogueRow[] }
  | { flags: boolean[] }
  | { go: true };

export type FromBuilder =
  | { progress: [stage: Stage, share: number] }
  | { askFlags: string[] }
  | { pause: true }
  | { rows: Row[] }
  | { lines: [id: string, line: Line][] }
  | { pages: [id: string, page: Page][] }
  | { done: true; complete: boolean }
  | { failed: string };

export const asValue = (message: ToBuilder | FromBuilder) => message as unknown as Value;
