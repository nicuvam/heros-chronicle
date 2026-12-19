import { ClaimError, type GameIcon, type GameIconKind, type MapKind, type MapLayer, type MapShow } from "longshot";
import { mapLoaded } from "longshot/game";
import { checked, checksReset, granted } from "longshot/items";
import { gameIcons, layer, override, type MapIcon, type MapMarkerSpec } from "longshot/map";
import { save } from "longshot/storage";
import { cached } from "./cached.ts";
import { hasData, LOOKS, PAGES, rowsAt, type Look, type Row, whenData } from "./data.ts";
import { aloneInAFrame } from "./frames.ts";
import { RECHECK_FRAMES, THINGS_PER_FRAME } from "./limits.ts";
import { debug, guard, orIfRefused, warnOnce } from "./log.ts";
import { isOpen, isUp, onPageChange, onUpChange, pageOn, perScreen, SCREENS } from "./map-screens.ts";
import { masterOn, onMaster } from "./master.ts";
import { ALL, GAME, LEFT, MINI_GAME, MINI_LEFT, MINI_SAME, NONE } from "./option-list.ts";
import { isOn, modeOf, onOpt } from "./options.ts";
import { onPins, pinnedIds } from "./pins.ts";
import { chestsHiddenOn, chestsOfGame, gameTicksShown, minimapMode, placeShow, type Seen, shownOn } from "./shown.ts";
import { forgetPlacements, gameRule, keysOf, onStates, placementChecked, placementRead,
  readPlacements } from "./status.ts";
import { gameIconRow, onFloor, type Spot, spotOf, thingsOn, type Thing } from "./things.ts";

type UntilBeaten = { alive: MapShow; unflagged: MapShow };
type IconKind = Extract<GameIconKind, "chest" | "skull" | "heart" | "boss" | "tablet">;
type Pass = { seen: Seen; things: readonly Thing[]; at: number; icons: MapMarkerSpec[]; ticks: MapMarkerSpec[];
  rows: Set<string> };
type Sent = { icons: string; ticks: string };
type Drawn = { page: string; icons: readonly MapMarkerSpec[]; refused: boolean };
type Marked = { page: string; rows: ReadonlySet<string> };
type Rule = { on: MapKind | null; key: string; show: MapShow };

const SCREEN_INDEX: Record<MapKind, 0 | 1> = { pause: 0, minimap: 1 };
const PICTURE_PROBE: MapIcon = { game: "OcarinaMelodyIcon_00" };
const PICTURE_PROBE_LAYER = "pictures", PICTURE_PROBE_PAGE = "KokiriForest_Child";
const ICONS_ORDER = 1, TICKS_ORDER = 2;
const TICK_LAYERS: Record<MapKind, string> = { pause: "pause-ticks", minimap: "minimap-ticks" };
const ICON_KINDS: readonly IconKind[] = ["chest", "skull", "heart", "boss", "tablet"];
const ROW_SHOWS: Record<number, MapShow> = { [ALL]: "always", [NONE]: "never", [LEFT]: "never", [GAME]: "game" };
const LEFT_BOSSES: UntilBeaten = { alive: "always", unflagged: "never" };
const NO_ROWS: ReadonlySet<string> = new Set();
const MINIMAP_FIRST: readonly MapKind[] = ["minimap", "pause"];

const layers = perScreen((on) => ({
  icons: layer(on, { order: ICONS_ORDER }), ticks: layer(TICK_LAYERS[on], { order: TICKS_ORDER }),
}));
const sent: Record<MapKind, Sent> = { pause: { icons: "[]", ticks: "[]" }, minimap: { icons: "[]", ticks: "[]" } };
const NOTHING_DRAWN: Drawn = { page: "", icons: [], refused: false };
const nothingDrawn = (): Record<MapKind, Drawn> => ({ pause: NOTHING_DRAWN, minimap: NOTHING_DRAWN });
let drawn = nothingDrawn();
const nothingMarked = () => perScreen((): Marked => ({ page: "", rows: NO_ROWS }));
let modShown = nothingMarked(), gameShown = nothingMarked();
const answering = perScreen(() => false);
const passes = new Map<MapKind, Pass>();
const due = new Set<MapKind>();
const overridden = new Map<string, Rule>();
const refusedKeys = new Set<string>();
const bossesDrawn = new Map<string, readonly number[]>();
let totalsSent: boolean | null = null;
let anyPicture: boolean | null = null;
let overriding = true;
let overridesDue = true;
let pinned = pinnedIds();
let sinceCheck = 0;

function markDue(screens: readonly MapKind[]) {
  for (const on of screens)
    due.add(on);
  if (screens.length)
    overridesDue = true;
}

const redo = () => markDue(SCREENS);
const drawnPage = (on: MapKind) => (on === "pause" && !isUp(on) ? pageOn("minimap") || pageOn(on) : pageOn(on));

function takesAnyPicture(): boolean {
  anyPicture ??= orIfRefused(() => {
    const probe = layer(PICTURE_PROBE_LAYER);
    probe.set([{ id: PICTURE_PROBE_LAYER, at: { page: PICTURE_PROBE_PAGE, xz: [0, 0] }, icon: PICTURE_PROBE,
      state: "hidden" }]);
    probe.clear();
    return true;
  }, (e) => {
    debug(`the map takes only its own icons as markers' pictures: the mod's own instead (${e.name})`);
    return false;
  });
  return anyPicture;
}

function pictureOf(row: Row, look: Look): { icon: MapIcon; scale: readonly number[] } | null {
  const picture = row.song === undefined ? undefined : look.games?.[`${row.song}`];
  return picture && takesAnyPicture() ? { icon: { game: picture.game }, scale: picture.scale } : null;
}

function markerAt(t: Thing, n: number, page: string, on: MapKind, look: Look): MapMarkerSpec {
  const picture = pictureOf(t.row, look), done = picture?.icon ?? look.done;
  return { id: `${page}/${n}`, at: { page, xz: t.xz }, ...onFloor(t.floor), icon: picture?.icon ?? look.icon,
    ...(done ? { done } : {}), scale: (picture?.scale ?? look.scale)[SCREEN_INDEX[on]], shadow: false,
    show: { pause: on === "pause", minimap: on === "minimap" }, data: { row: t.row.id } };
}

function draw(pass: Pass, t: Thing, marker: MapMarkerSpec) {
  pass.icons.push(marker);
  pass.rows.add(t.row.id);
}

function asDrawn(page: string, t: Thing): Thing {
  const beside = PAGES[page]?.beside, boss = bossesDrawn.get(page);
  return t.row.kind === "container" && boss && beside ? { ...t, xz: [boss[0] + beside[0], boss[1] + beside[1]] } : t;
}

export function drawnSpotOf(page: string, id: string): Spot | null {
  const thing = spotOf(page, id);
  return thing ? asDrawn(page, thing) : null;
}

function place(on: MapKind, pass: Pass, thing: Thing, n: number) {
  const page = pass.seen.page, t = asDrawn(page, thing);
  const [plain, done] = shownOn(on, t.row, pass.seen, pinned.has(t.row.id));
  if (t.row.kind === "place") {
    if (done)
      draw(pass, t, markerAt(t, n, page, on, LOOKS.placeTick));
    return;
  }
  const look = LOOKS.kinds[t.row.kind];
  if (!look || !(plain || done))
    return;
  draw(pass, t, { ...markerAt(t, n, page, on, look), state: done ? "done" : "todo" });
  if (done && look.tick)
    pass.ticks.push(markerAt(t, n, page, on, LOOKS.tick));
}

export const markedRow = (data: unknown): string | null => (data && typeof data === "object" && "row" in data &&
  typeof data.row === "string" ? data.row : null);

const rowsOf = (icons: readonly GameIcon[], wanted: (g: GameIcon) => boolean): ReadonlySet<string> =>
  new Set(icons.flatMap((g) => (wanted(g) ? gameIconRow(g)?.id ?? [] : [])));

const answersFor = (on: MapKind, page: string) =>
  isUp(on) && (on === "pause" || !isOpen("pause") || pageOn("pause") !== page);

function begin(on: MapKind) {
  due.delete(on);
  const page = drawnPage(on), things = page ? thingsOn(page) : [], icons = page ? gameIcons(page) : [];
  readPlacements(things.flatMap((t) => keysOf(t.row)));
  if (answersFor(on, page))
    gameShown[on] = { page, rows: rowsOf(icons, (g) => g.shown) };
  const boss = icons.find((g) => g.kind === "boss" && g.drawnAt)?.drawnAt?.xz;
  if (boss)
    bossesDrawn.set(page, boss);
  passes.set(on, { seen: { page }, things, at: 0, icons: [], ticks: [], rows: new Set() });
}

function setIfChanged(target: MapLayer, name: string, markers: MapMarkerSpec[], was: string): string | null {
  const now = JSON.stringify(markers);
  if (now === was)
    return was;
  return orIfRefused<string | null>(() => {
    target.set(markers);
    return now;
  }, (e) => {
    warnOnce(`markers:${e.name}`, `the map can't take the markers of the layer ${name}: tried again later`, e);
    return null;
  });
}

function send(on: MapKind, pass: Pass) {
  const was = sent[on];
  const icons = setIfChanged(layers[on].icons, on, pass.icons, was.icons);
  const ticks = setIfChanged(layers[on].ticks, TICK_LAYERS[on], pass.ticks, was.ticks);
  sent[on] = { icons: icons ?? was.icons, ticks: ticks ?? was.ticks };
  drawn[on] = { page: pass.seen.page, icons: pass.icons, refused: icons === null || ticks === null };
  if (icons !== null)
    modShown[on] = { page: pass.seen.page, rows: pass.rows };
}

export const drawnOn = (on: MapKind): Drawn => drawn[on];
export const iconDrawn = (on: MapKind, page: string, id: string) =>
  [modShown[on], gameShown[on]].some((s) => s.page === page && s.rows.has(id));
export const countersTotalsShown = () => totalsSent === true;

const minimapRow = (on: MapKind) => (on === "pause" ? MINI_SAME : minimapMode());

function bossRule(on: MapKind): MapShow | UntilBeaten {
  const row = modeOf("bosses"), m = minimapRow(on);
  if (m === MINI_GAME)
    return "game";
  if (m === MINI_SAME)
    return row === LEFT ? LEFT_BOSSES : ROW_SHOWS[row];
  if (m !== MINI_LEFT || row === NONE)
    return "never";
  return row === LEFT ? LEFT_BOSSES : { alive: ROW_SHOWS[row], unflagged: ROW_SHOWS[row] };
}

function tabletRule(on: MapKind): MapShow {
  const m = minimapRow(on);
  return m === MINI_GAME ? "game" : m === MINI_SAME || m === MINI_LEFT ? ROW_SHOWS[modeOf("tablets")] : "never";
}

const bossPlacements = (page: string) =>
  (page ? gameIcons(page).flatMap((g) => (g.kind === "boss" && g.placement ? [g.placement] : [])) : []);

function bossShow(page: string, rule: UntilBeaten): MapShow {
  const flag = PAGES[page]?.boss;
  return !flag ? rule.unflagged : gameRule(flag) ? "never" : rule.alive;
}

function wantedShows(): Map<string, Rule> {
  const out = new Map<string, Rule>();
  if (!masterOn())
    return out;
  const want = (on: MapKind | null, key: string, show: MapShow) => {
    if (show !== "game")
      out.set(`${on ?? "both"}:${key}`, { on, key, show });
  };
  want(null, "skull", gameTicksShown("skull") ? "game" : "never");
  want(null, "heart", gameTicksShown("heart") ? "game" : "never");
  const bosses = new Map<string, string[]>();
  for (const on of SCREENS) {
    const boss = bossRule(on), page = drawnPage(on);
    want(on, "chest", chestsOfGame(on) ? "game" : "never");
    for (const placement of chestsHiddenOn(on, page, pinned))
      want(on, placement, "never");
    want(on, "tablet", tabletRule(on));
    for (const { row } of page ? thingsOn(page) : [])
      if (row.kind === "place")
        for (const placement of row.placements ?? [])
          want(on, placement, placeShow(on, row, pinned.has(row.id)));
    if (typeof boss === "string") {
      want(on, "boss", boss);
      continue;
    }
    want(on, "boss", boss.unflagged);
    const show = bossShow(page, boss);
    if (show !== boss.unflagged)
      for (const placement of cached(bosses, page, bossPlacements))
        want(on, placement, show);
  }
  return out;
}

const isIconKind = (key: string): key is IconKind => (ICON_KINDS as readonly string[]).includes(key);

function overrideAs({ on, key }: Rule, show: MapShow): boolean {
  return orIfRefused(() => {
    override(isIconKind(key) ? key : { placement: key }, on ? { show, screen: on } : { show });
    return true;
  }, (e) => {
    if (e instanceof ClaimError)
      overriding = false;
    else
      refusedKeys.add(`${key}:${show}`);
    warnOnce(`override:${e.name}`, `the game's own map icons can't be switched (${key})`, e);
    return false;
  });
}

function syncOverrides() {
  overridesDue = false;
  if (!overriding)
    return;
  const wanted = wantedShows();
  for (const [id, rule] of wanted)
    if (overridden.get(id)?.show !== rule.show && !refusedKeys.has(`${rule.key}:${rule.show}`) &&
      overrideAs(rule, rule.show))
      overridden.set(id, rule);
  for (const [id, rule] of [...overridden])
    if (!wanted.has(id) && overrideAs(rule, "game"))
      overridden.delete(id);
  const totals = masterOn() && isOn("totals");
  if (totals !== totalsSent && overriding && overrideCounters(totals))
    totalsSent = totals;
}

function overrideCounters(totals: boolean): boolean {
  return orIfRefused(() => {
    override("counters", { totals });
    debug(`the counters' totals ${totals ? "shown" : "as the game's"}`);
    return true;
  }, (e) => {
    warnOnce("counters", "the counters' totals can't be switched", e);
    return false;
  });
}

function step(on: MapKind, pass: Pass, most: number) {
  const end = Math.min(pass.things.length, pass.at + most);
  for (; pass.at < end; pass.at++)
    place(on, pass, pass.things[pass.at], pass.at);
}

function followAnswering() {
  for (const on of SCREENS) {
    const now = answersFor(on, drawnPage(on));
    if (now && !answering[on])
      screenChanged([on]);
    answering[on] = now;
  }
}

export function updateMarkers() {
  if (!hasData())
    return;
  followAnswering();
  if (++sinceCheck >= RECHECK_FRAMES) {
    sinceCheck = 0;
    markDue(SCREENS.filter(isUp));
  }
  if (overridesDue)
    syncOverrides();
  let budget = THINGS_PER_FRAME, begun = false;
  for (const on of isUp("minimap") && !isUp("pause") ? MINIMAP_FIRST : SCREENS) {
    if (!begun && !passes.has(on) && due.has(on)) {
      begin(on);
      begun = true;
    }
    const pass = passes.get(on);
    if (!pass || budget <= 0)
      continue;
    const before = pass.at;
    step(on, pass, budget);
    budget -= pass.at - before;
    if (pass.at < pass.things.length)
      continue;
    passes.delete(on);
    send(on, pass);
  }
}

export const markersGuard = guard("the map's markers", clearMarkers);

function clearMarkers() {
  passes.clear();
  due.clear();
  drawn = nothingDrawn();
  modShown = nothingMarked();
  gameShown = nothingMarked();
  for (const on of SCREENS) {
    layers[on].icons.clear();
    layers[on].ticks.clear();
  }
  for (const rule of overridden.values())
    overrideAs(rule, "game");
  overridden.clear();
  if (totalsSent)
    overrideCounters(false);
}

function screenChanged(screens: readonly MapKind[]) {
  for (const on of screens)
    passes.delete(on);
  markDue(screens);
  if (hasData())
    syncOverrides();
}

onPageChange((on) => markersGuard(() => screenChanged(on === "minimap" && !isUp("pause") ? SCREENS : [on])));
onUpChange((on) => markersGuard(() => screenChanged(isUp(on) || on === "pause" ? [on] : [])));
whenData(() => aloneInAFrame(redo));
onOpt(null, redo);
onMaster(redo);
onPins(() => {
  pinned = pinnedIds();
  redo();
});
mapLoaded.on(redo);
save.loaded.on(() => {
  forgetPlacements();
  pinned = pinnedIds();
  redo();
});
checked.on((ev) => {
  if (!rowsAt(ev.id).length && !placementRead(ev.id))
    return;
  placementChecked(ev.id, ev.resets);
  redo();
});
checksReset.on(() => {
  forgetPlacements();
  redo();
});
granted.on(redo);
onStates(redo);
