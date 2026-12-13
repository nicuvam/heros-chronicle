import { MAP_OBJECT, RECORDS, type Page } from "./data.ts";
import { pointerAt, readView, u64 } from "./game-memory.ts";
import type { Box, Point } from "./hud.ts";

export const MAP_SCREEN_VTABLE = 0x84c08300n;
export const PAGE_NAME = 0x1420;
export const IS_MINIMAP = 0x2350, ICONS = 0x390;
export const AREA_SHOWN = 0x1360;
export const COMPASS_BYTE = MAP_OBJECT.compass, MOD_SWITCHES_BYTE = MAP_OBJECT.switches;
export const ICONS_HEAD_BYTES = MOD_SWITCHES_BYTE + 1;

export type Pool = { count: number; slots: number };
type Layer = { list: number; capacity: number; count: number; size: number; pool: Pool };
const { chests } = MAP_OBJECT;
export const CHESTS: Layer = { list: chests.list, capacity: chests.capacity, count: 0x358, size: chests.size,
  pool: { count: 0x78, slots: 0x80 } };
export const CHEST_HIDDEN = chests.hidden;
export const TICKS: Layer = { list: 0x1c8, capacity: 0x1c0, count: 0x368, size: 200,
  pool: { count: 0xb8, slots: 0xc0 } };
const MAX_READ_BYTES = 0x10000;

export const SCREEN_LAYOUT = 0x28, LAYOUT_TABLE = 0x80, RES_PANE_NAMES = 0x20;
export const TABLE_RES = 0xf8, TABLE_FIRST_PANE = 0x100, TABLE_COUNT = 0x13c;
export const PANE_BYTES = 0xb0;
const MAX_PANES = 512, PANE_NAME_MAX = 48;
export const PANE_TRANSFORM = 0x28;
const PANE_BOX_BYTES = 0x38;
const TRANSFORM_X_AXIS = 0, TRANSFORM_TRANSLATION = 0x24;
export const TRANSFORM_Y_AXIS = 0xc, PANE_SIZE = 0x30;
export const PANE_TRANSLATION = PANE_TRANSFORM + TRANSFORM_TRANSLATION;
const panesByTable = new Map<number, Map<string, number>>();
const unreadTables = new Map<number, number>();
const UNREAD_RETRY_CALLS = 60;

const GAME_DRAWN_CHESTS = new Map(RECORDS.flatMap((r) => (r.tb && r.placement ? [[r.placement, r] as const] : [])));

const f32 = (v: DataView, o: number) => v.getFloat32(o, true);

function stringIn(v: DataView, at: number, max: number): string {
  const bytes = new Uint8Array(v.buffer, at, max), end = bytes.indexOf(0);
  return String.fromCharCode(...bytes.subarray(0, end < 0 ? max : end));
}

function gameString(at: number, max = 64): string {
  const v = at ? readView(at, max) : null;
  return v ? stringIn(v, 0, max) : "";
}

export function pageOf(screen: number): string {
  return gameString(pointerAt(screen + PAGE_NAME));
}

function paneNames(list: DataView, count: number): string[] {
  const at = Array.from({ length: count }, (_, i) => u64(list, 8 * i));
  const from = Math.min(...at), span = Math.max(...at) + PANE_NAME_MAX - from;
  const all = span <= MAX_READ_BYTES ? readView(from, span) : null;
  return at.map((a) => (all ? stringIn(all, a - from, PANE_NAME_MAX) : gameString(a, PANE_NAME_MAX)));
}

function readPanes(table: number): Map<string, number> {
  const panes = new Map<string, number>();
  const head = readView(table + TABLE_RES, TABLE_COUNT + 2 - TABLE_RES);
  const res = head ? u64(head, 0) : 0, first = head ? u64(head, TABLE_FIRST_PANE - TABLE_RES) : 0;
  const count = head ? Math.min(head.getUint16(TABLE_COUNT - TABLE_RES, true), MAX_PANES) : 0;
  const names = res ? pointerAt(res + RES_PANE_NAMES) : 0;
  const list = names && count && first ? readView(names, 8 * count) : null;
  if (list)
    paneNames(list, count).forEach((name, i) => panes.set(name, first + PANE_BYTES * i));
  return panes;
}

function paneTable(layout: number): number {
  return layout ? pointerAt(layout + LAYOUT_TABLE) : 0;
}

export function firstPane(layout: number): number {
  const table = paneTable(layout);
  return table ? pointerAt(table + TABLE_FIRST_PANE) : 0;
}

export function layoutPanes(screen: number): Map<string, number> | null {
  const table = paneTable(pointerAt(screen + SCREEN_LAYOUT));
  if (!table)
    return null;
  const known = panesByTable.get(table);
  if (known)
    return known;
  const calls = unreadTables.get(table) ?? 0;
  if (calls % UNREAD_RETRY_CALLS === 0) {
    const panes = readPanes(table);
    if (panes.size) {
      panesByTable.set(table, panes);
      unreadTables.delete(table);
      return panes;
    }
  }
  unreadTables.set(table, calls + 1);
  return new Map();
}

export function paneCentre(pane: number): Point | null {
  const v = readView(pane + PANE_TRANSLATION, 8);
  return v ? { x: f32(v, 0), y: f32(v, 4) } : null;
}

export function paneBox(pane: number): Box | null {
  const v = pane ? readView(pane + PANE_TRANSFORM, PANE_BOX_BYTES) : null;
  if (!v)
    return null;
  const axisScale = (axis: number) => Math.hypot(f32(v, axis), f32(v, axis + 4));
  return { x: f32(v, TRANSFORM_TRANSLATION), y: f32(v, TRANSFORM_TRANSLATION + 4),
    hw: f32(v, PANE_SIZE) * axisScale(TRANSFORM_X_AXIS) / 2,
    hh: f32(v, PANE_SIZE + 4) * axisScale(TRANSFORM_Y_AXIS) / 2 };
}

export function layerList(head: DataView, l: Layer): { start: number; n: number; view: DataView } | null {
  const n = Math.min(head.getInt32(l.count, true), head.getUint32(l.capacity, true)), start = u64(head, l.list);
  const view = start && n > 0 && n * l.size <= MAX_READ_BYTES ? readView(start, n * l.size) : null;
  return view ? { start, n, view } : null;
}

export function chestAt(view: DataView, at: number) {
  return GAME_DRAWN_CHESTS.get(view.getBigUint64(at, true).toString(16).padStart(16, "0"));
}

export const TICK_X = 0x8, TICK_Z = 0x10, TICK_TYPE = 0x14, TICK_INVISIBLE = 0xc0;
export const HEART_TICK = 6, SKULL_TICK = 7;
const SAME_SPOT = 0.5;

export function tickSpot(view: DataView, at: number): { x: number; z: number } {
  return { x: f32(view, at + TICK_X), z: f32(view, at + TICK_Z) };
}

export function tickCollect(collect: NonNullable<Page["collect"]>, view: DataView, at: number) {
  const { x, z } = tickSpot(view, at);
  return collect.find((e) => Math.abs(e[1] - x) < SAME_SPOT && Math.abs(e[2] - z) < SAME_SPOT);
}

export function isMapScreen(screen: number): boolean {
  return readView(screen, 8)?.getBigUint64(0, true) === MAP_SCREEN_VTABLE;
}

export function isNativeChest(placement: string): boolean {
  return GAME_DRAWN_CHESTS.has(placement);
}
