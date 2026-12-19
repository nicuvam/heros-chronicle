import type { Value } from "longshot";
import { global } from "longshot/storage";
import { orIfRefused, warn, whenRefused } from "../log.ts";
import type { Line, Model, Page, Row } from "./model.ts";
import { turn, turnAlone } from "./steps.ts";
import { BUILD } from "./tables.ts";

export type Key = { reads: string; build: string; rowParts: number; lineParts: number; pageParts: number };

const STORED = "gamedata/", KEY = `${STORED}key`;
const PARTS = { rows: `${STORED}rows/`, lines: `${STORED}lines/`, pages: `${STORED}pages/` };
const ROWS_A_VALUE = 40, LINES_A_VALUE = 80, PAGES_A_VALUE = 2;

function chunks<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

function parts<T>(get: (name: string) => Value | null, prefix: string, count: number,
  is: (v: unknown) => v is T): T[] | null {
  const all: T[] = [];
  for (let i = 0; i < count; i++) {
    const part = get(`${prefix}${i}`);
    if (!Array.isArray(part))
      return null;
    for (const item of part) {
      if (!is(item))
        return null;
      all.push(item);
    }
  }
  return all;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const isText = (v: unknown) => typeof v === "string";
const isRow = (r: unknown): r is Row => isObject(r) && isText(r.id) && isText(r.kind);
const isCount = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
const isThing = (t: unknown) => Array.isArray(t) && isText(t[0]) && typeof t[1] === "number" &&
  typeof t[2] === "number";
const isNamed = <T>(is: (v: unknown) => boolean) => (p: unknown): p is [string, T] =>
  Array.isArray(p) && p.length === 2 && isText(p[0]) && is(p[1]);
const isLine = isNamed<Line>(isObject);
const isPage = isNamed<Page>((pg) => isObject(pg) && Array.isArray(pg.things) && pg.things.every(isThing));
const isKey = (k: unknown): k is Key => isObject(k) && [k.reads, k.build].every(isText) &&
  [k.rowParts, k.lineParts, k.pageParts].every(isCount);

export type NotStored = "none" | "game" | "mod" | "broken" | "unreadable";

export function storedOrWhy(get: (name: string) => Value | null, reads: string): Model | NotStored {
  const key = get(KEY);
  if (key === null)
    return "none";
  if (!isKey(key))
    return "broken";
  if (key.build !== BUILD)
    return "mod";
  if (key.reads !== reads)
    return "game";
  const rows = parts(get, PARTS.rows, key.rowParts, isRow);
  const lines = parts(get, PARTS.lines, key.lineParts, isLine);
  const pages = parts(get, PARTS.pages, key.pageParts, isPage);
  return rows && lines && pages ? { rows, lines: Object.fromEntries(lines), pages: Object.fromEntries(pages) }
    : "broken";
}

export function cachedCopy(reads: string): Model | NotStored {
  return orIfRefused(() => storedOrWhy((name) => global.get(name), reads), (e) => {
    warn("the stored map data can't be read: read from the game again", e);
    return "unreadable";
  });
}

export function forgetStored() {
  orIfRefused(() => global.remove(KEY), (e) => warn("the stored map data can't be forgotten", e));
}

type Stored = [name: string, value: Value];

export function storedValues(model: Model, reads: string): { parts: Stored[]; key: Stored } {
  const rows = chunks(model.rows, ROWS_A_VALUE), lines = chunks(Object.entries(model.lines), LINES_A_VALUE);
  const pages = chunks(Object.entries(model.pages), PAGES_A_VALUE);
  const key: Key = { reads, build: BUILD, rowParts: rows.length, lineParts: lines.length, pageParts: pages.length };
  const parts = [...rows.map((r, i) => [`${PARTS.rows}${i}`, r] as const),
    ...lines.map((l, i) => [`${PARTS.lines}${i}`, l] as const),
    ...pages.map((p, i) => [`${PARTS.pages}${i}`, p] as const)];
  return { parts: parts.map(([name, value]): Stored => [name, value as unknown as Value]),
    key: [KEY, key as unknown as Value] };
}

export async function store(model: Model, reads: string) {
  try {
    const { parts, key } = storedValues(model, reads);
    global.remove(KEY);
    for (const [name, value] of parts) {
      await turnAlone();
      global.set(name, value);
    }
    const kept = new Set(parts.map(([name]) => name));
    await turn();
    for (const name of global.keys())
      if (name.startsWith(STORED) && !kept.has(name))
        global.remove(name);
    global.set(...key);
  } catch (e) {
    whenRefused(() => warn("the map data read from the game can't be kept: it is read again at the next start", e))(e);
  }
}
