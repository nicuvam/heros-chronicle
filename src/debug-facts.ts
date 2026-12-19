import { has, type GameIconKind, type MapKind } from "longshot";
import { t } from "longshot/i18n";
import { gameIcons, screen } from "longshot/map";
import permissions from "longshot/permissions";
import { modTime } from "longshot/stats";
import { PAGES, ROWS, row as rowOf, type KindName, type Row } from "./data.ts";
import { describe } from "./describe.ts";
import { buildPercent } from "./gamedata/build.ts";
import { dataSource, readingNow } from "./gamedata/start.ts";
import { MS_A_SECOND } from "./limits.ts";
import { fitLogLine, refusalsNow } from "./log.ts";
import { pageOn, shownScreen } from "./map-screens.ts";
import { countersTotalsShown, drawnOn, markedRow } from "./markers.ts";
import { masterOn } from "./master.ts";
import { areaNameOf, namesRead } from "./names.ts";
import { naviLastChoice, naviRestLeftMs } from "./navi-voice.ts";
import { OPTION, type OptionId } from "./option-list.ts";
import { choiceOf, isOn } from "./options.ts";
import { currentPins, droppedPins, pinnedIds, pinnedOn } from "./pins.ts";
import { hiddenAsOtherAge, settingOf } from "./shown.ts";
import { isDone } from "./status.ts";
import { textsVersion } from "./texts.ts";
import { thingsOn, type Thing } from "./things.ts";

export type Tone = "good" | "warn" | "danger" | "ink";
export type Tile = { label: string; value: string; tone: Tone; sub: string; said: string | null };
export type Table = { head: string[]; rows: string[][]; more: number };
export type MapFacts = { heading: string; refused: boolean; kinds: Table; game: string[]; counters: string };

export const MOST_ROWS = 64;
const MOD_PERMISSIONS = ["content.read", "state.read", "items.read", "map.draw", "navi", "ui.hud", "ui.settings",
  "storage", "gfx.world"];
const MOST_UNNAMED = 16, MOST_REPORT_LINES = 40;
const BUSY_MS = 1, WARNED_MS = 2, STOPPED_MS = 50;
const GAME_ICON_KINDS: readonly GameIconKind[] = ["chest", "skull", "heart", "boss", "tablet", "facility", "other"];

const seconds = (n: number) => (n / MS_A_SECOND).toFixed(1);
const yesNo = (on: boolean) => t(on ? "debug.yes" : "debug.no");
const capped = (head: string[], rows: string[][], total = rows.length): Table =>
  ({ head, rows: rows.slice(0, MOST_ROWS), more: Math.max(0, total - MOST_ROWS) });

export const moreLines = (n: number) => (n > 0 ? [t("debug.more", { n: `${n}` })] : []);

function areaName(page: string): string {
  const name = areaNameOf(page);
  return name ? t("debug.map.name", { name, page }) : page;
}

const floorNumber = (page: string, floor: number) => `${floor - (PAGES[page]?.low ?? 0) + 1}`;

function mapTitle(on: MapKind, page: string): string {
  const floor = screen({ kind: on })?.floor ?? null, name = areaName(page);
  return floor === null ? name : t("debug.map.floor", { name, n: floorNumber(page, floor) });
}

const readsGame = () => permissions.has("state.read");

export function screenNow(): { on: MapKind; page: string } | null {
  const on = shownScreen(), page = pageOn(on);
  return page && readsGame() ? { on, page } : null;
}

const pageNow = () => screenNow()?.page ?? "";

function drawnHere(on: MapKind, page: string) {
  const drawn = drawnOn(on);
  return drawn.page === page ? drawn.icons : [];
}

const ms = (n: number) => n.toFixed(2);

export const scriptLimits = () => t("debug.script.limits", { warned: `${WARNED_MS}`, stopped: `${STOPPED_MS}` });

function scriptTile(): Tile {
  const label = t("debug.tile.script"), time = modTime();
  if (!time)
    return { label, value: t("debug.script.measuring"), tone: "ink", sub: scriptLimits(), said: null };
  const tone: Tone = time.frameMs >= WARNED_MS ? "danger" : time.frameMs >= BUSY_MS ? "warn" : "good";
  return { label, value: t("debug.script.ms", { ms: ms(time.frameMs) }), tone, said: null,
    sub: t("debug.script.sub", { average: ms(time.averageMs), most: ms(time.maxMs) }) };
}

function dataTile(): Tile {
  const label = t("debug.tile.data"), source = dataSource();
  const counts = t("debug.data.counts", { rows: `${ROWS.length}`, pages: `${Object.keys(PAGES).length}` });
  if (readingNow())
    return { label, value: t("debug.data.reading", { done: `${buildPercent()}` }), tone: "warn",
      sub: counts, said: t("debug.data.readingNow") };
  const tile = (value: string, tone: Tone, sub: string): Tile => ({ label, value, tone, sub, said: value });
  if (source.from === "game" && source.state === "failed")
    return tile(t("debug.data.failed"), "danger", source.error);
  return ROWS.length ? tile(t("debug.data.ready"), "good", counts) : tile(t("debug.data.waiting"), "warn", counts);
}

function mapTile(): Tile {
  const label = t("debug.tile.map"), now = screenNow();
  const refused = refusalsNow().list.length;
  const value = now ? mapTitle(now.on, now.page) : "-";
  return { label, value, tone: "ink", said: value,
    sub: t("debug.map.icons", { n: `${now ? drawnHere(now.on, now.page).length : 0}`, refused: `${refused}` }) };
}

function pinsTile(): Tile {
  const page = pageNow(), pins = currentPins();
  return { label: t("debug.tile.pins"), value: `${pins.length}`, tone: "ink", said: `${pins.length}`,
    sub: t("debug.pins.here", { n: `${pinnedOn(page).length}` }) };
}

function naviTile(): Tile {
  const left = naviRestLeftMs(), choice = naviLastChoice();
  return { label: t("debug.tile.navi"),
    value: left ? t("debug.navi.waiting", { s: seconds(left) }) : t("debug.navi.ready"), tone: left ? "warn" : "good",
    sub: choice === null ? t("debug.navi.silent") : t(`page.choices.navi.${choice}`), said: null };
}

function permissionsTile(): Tile {
  const missing = MOD_PERMISSIONS.filter((p) => !permissions.has(p));
  const value = t("debug.permissions.held", { held: `${MOD_PERMISSIONS.length - missing.length}`,
    all: `${MOD_PERMISSIONS.length}` });
  return { label: t("debug.tile.permissions"), value, said: value,
    tone: missing.length ? "danger" : "good",
    sub: missing.length ? t("debug.permissions.missing", { names: missing.join(", ") }) : t("debug.permissions.all") };
}

export function tiles(): Tile[] {
  return [...(has("stats.modTime") ? [scriptTile()] : []), dataTile(), mapTile(), pinsTile(), naviTile(),
    permissionsTile()];
}

const kindName = (kind: string) => t(`debug.kinds.${kind}`);

function kindsTable(on: MapKind, page: string): Table {
  const counts = new Map<KindName, [onPage: number, shown: number, done: number]>();
  for (const thing of thingsOn(page)) {
    const c = counts.get(thing.row.kind) ?? [0, 0, 0];
    c[0]++;
    counts.set(thing.row.kind, c);
  }
  for (const m of drawnHere(on, page)) {
    const kind = rowOf(markedRow(m.data) ?? "")?.kind, c = kind && counts.get(kind);
    if (c)
      c[m.state === "todo" ? 1 : 2]++;
  }
  const rows = [...counts].map(([kind, [onPage, shown, done]]) =>
    [kindName(kind), `${onPage}`, `${shown}`, `${done}`, `${Math.max(0, onPage - shown - done)}`]);
  return capped(["kind", "page", "shown", "done", "hidden"].map((h) => t(`debug.map.head.${h}`)), rows);
}

function gameIconLines(page: string): string[] {
  const icons = gameIcons(page);
  return GAME_ICON_KINDS.flatMap((kind) => {
    const of = icons.filter((g) => g.kind === kind), shown = of.filter((g) => g.shown).length;
    return of.length ? [t("debug.map.gameIcon", { kind: t(`debug.map.gameKinds.${kind}`), shown: `${shown}`,
      hidden: `${of.length - shown}` })] : [];
  });
}

export function mapFacts(on: MapKind, page: string): MapFacts {
  return { heading: `${t(`debug.map.screen.${on}`)}: ${mapTitle(on, page)}`, refused: drawnOn(on).refused,
    kinds: kindsTable(on, page), game: gameIconLines(page),
    counters: t(countersTotalsShown() ? "debug.map.totals.on" : "debug.map.totals.off") };
}

function settingText(id: OptionId): string {
  const o = OPTION[id];
  const value = "choices" in o ? t(`page.choices.${o.choices}.${choiceOf(o.id)}`)
    : t(isOn(o.id) ? "debug.on" : "debug.off");
  return `${t(`page.opt.${id}.l`)}: ${value}`;
}

function decidedBy(r: Row, on: MapKind): string {
  if (!masterOn())
    return t("debug.map.iconsOff");
  if (hiddenAsOtherAge(r))
    return t("debug.map.otherAge");
  const setting = settingOf(r);
  const own = setting ? [settingText(setting)] : [];
  return [...own, ...(on === "minimap" ? [settingText("minimap")] : [])].join("; ");
}

type Named = { thing: Thing; name: string };
const named = new WeakMap<readonly Thing[], { texts: number; rows: readonly Named[] }>();

function namedRows(page: string, things: readonly Thing[]): readonly Named[] {
  const texts = textsVersion(), kept = named.get(things);
  if (kept?.texts === texts)
    return kept.rows;
  const rows = things.slice(0, MOST_ROWS)
    .map((thing) => ({ thing, name: describe(thing.row.id, page)[0]?.text || thing.row.id }));
  named.set(things, { texts, rows });
  return rows;
}

export function everyIcon(on: MapKind, page: string): Table {
  const pinned = pinnedIds(), things = thingsOn(page);
  const rows = namedRows(page, things).map(({ thing, name }) => [name, kindName(thing.row.kind),
    thing.floor === undefined ? "" : floorNumber(page, thing.floor),
    yesNo(isDone(thing.row)), yesNo(pinned.has(thing.row.id)), decidedBy(thing.row, on)]);
  return capped(["name", "kind", "floor", "done", "pinned", "setting"].map((h) => t(`debug.map.cols.${h}`)), rows,
    things.length);
}

export function dataLines(): string[] {
  const source = dataSource(), names = namesRead(MOST_UNNAMED);
  const lines = source.from === "saved" ? [t("debug.data.saved")]
    : [t("debug.data.read"), t(`debug.data.why.${source.why}`)];
  if (source.from === "game" && source.state === "partial")
    lines.push(t("debug.data.partial"));
  if (source.from === "game" && source.state !== "reading")
    lines.push(t("debug.data.took", { s: seconds(source.tookMs) }));
  if (source.from === "game" && source.state === "failed")
    lines.push(t("debug.data.stopped", { error: source.error }));
  lines.push(t(names.reading ? "debug.data.namesReading" : "debug.data.names",
    { read: `${names.read}`, all: `${names.all}` }));
  if (!names.reading && names.unnamed.length)
    lines.push(t("debug.data.unnamed", { ids: names.unnamed.join(", ") }));
  return lines;
}

export function pinsTable(): Table {
  const here = pageNow();
  const byPage = new Map<string, [pins: number, done: number]>();
  const reads = readsGame();
  for (const p of currentPins()) {
    const c = byPage.get(p.page) ?? [0, 0];
    c[0]++;
    const row = rowOf(p.row);
    c[1] += reads && row && isDone(row) ? 1 : 0;
    byPage.set(p.page, c);
  }
  const rows = [...byPage].sort(([a, x], [b, y]) => Number(b === here) - Number(a === here) || y[0] - x[0])
    .map(([page, [pins, done]]) => [areaName(page), `${pins}`, `${done}`]);
  return capped(["area", "pins", "done"].map((h) => t(`debug.pins.head.${h}`)), rows);
}

export function pinLines(): string[] {
  const dropped = droppedPins();
  return [...(currentPins().length ? [] : [t("debug.pins.none")]),
    ...(dropped ? [t("debug.pins.dropped", { n: `${dropped}` })] : [])];
}

export function refusalLines(most: number): string[] {
  const { list, leftOut } = refusalsNow();
  if (!list.length)
    return [t("debug.map.noRefusals")];
  return [...list.slice(0, most).map(([what, why]) => `${what}: ${why}`),
    ...moreLines(Math.max(0, list.length - most) + leftOut)];
}

const tableText = (table: Table) =>
  [...[table.head, ...table.rows].map((r) => r.join(" | ")), ...moreLines(table.more)];

const tileText = (tile: Tile, shown: string) => `${tile.label}: ${shown} (${tile.sub})`;

export const saidLines = (all: readonly Tile[]) =>
  all.flatMap((tile) => (tile.said === null ? [] : [tileText(tile, tile.said)]));

export function report(): string[] {
  const now = screenNow(), map = now ? mapFacts(now.on, now.page) : null;
  const before = [t("debug.report.title"), ...tiles().map((tile) => tileText(tile, tile.value)),
    `[${t("debug.tabs.map")}]`,
    ...(map ? [map.heading, ...(map.refused ? [t("debug.map.refused")] : []),
      ...tableText(map.kinds), ...map.game, map.counters] : [t("debug.map.none")]),
    `[${t("debug.map.refusals")}]`];
  const after = [`[${t("debug.tabs.data")}]`, ...dataLines(),
    `[${t("debug.tabs.pins")}]`, ...tableText(pinsTable()), ...pinLines()];
  const refusals = refusalLines(Math.max(1, MOST_REPORT_LINES - before.length - after.length - 1));
  return [...before, ...refusals, ...after].slice(0, MOST_REPORT_LINES).map(fitLogLine);
}
