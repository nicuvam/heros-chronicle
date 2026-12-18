import { ClaimError, type GameIcon, type GameIconKind, type MapKind, type MapLayer, type MapShow } from "longshot";
import { mapLoaded } from "longshot/game";
import { checked, checksReset, granted } from "longshot/items";
import { gameIcons, layer, override, type MapMarkerSpec } from "longshot/map";
import { save } from "longshot/storage";
import { cached } from "./cached.ts";
import { hasData, isOwnPlacement, LOOKS, PAGES, type Look, whenData } from "./data.ts";
import { RECHECK_FRAMES, THINGS_PER_FRAME } from "./limits.ts";
import { debug, guard, orIfRefused, warnOnce } from "./log.ts";
import { isOpen, isUp, onPageChange, onUpChange, pageOn, perScreen, SCREENS } from "./map-screens.ts";
import { masterOn, onMaster } from "./master.ts";
import { ALL, GAME, LEFT, MINI_GAME, MINI_LEFT, MINI_SAME, NONE } from "./option-list.ts";
import { isOn, modeOf, onOpt } from "./options.ts";
import { onPins, pinnedIds } from "./pins.ts";
import { chestsHiddenOn, chestsOfGame, gameTicksShown, minimapMode, type Seen, shownOn } from "./shown.ts";
import { forgetPlacements, gameRule, placementChecked, placementsOf, readPlacements } from "./status.ts";
import { gameIconEntry, onFloor, thingsOn, type Thing } from "./things.ts";

type UntilBeaten = { alive: MapShow; unflagged: MapShow };
type IconKind = Extract<GameIconKind, "chest" | "skull" | "heart" | "boss" | "tablet">;
type Pass = { seen: Seen; things: readonly Thing[]; at: number; icons: MapMarkerSpec[]; ticks: MapMarkerSpec[];
  entries: Set<string> };
type Sent = { icons: string; ticks: string };
type Drawn = { page: string; icons: readonly MapMarkerSpec[]; refused: boolean };
type Marked = { page: string; entries: ReadonlySet<string> };
type Rule = { on: MapKind | null; key: string; show: MapShow };

const SCREEN_INDEX: Record<MapKind, 0 | 1> = { pause: 0, minimap: 1 };
const ICONS_ORDER = 1, TICKS_ORDER = 2;
const TICK_LAYERS: Record<MapKind, string> = { pause: "pause-ticks", minimap: "minimap-ticks" };
const ICON_KINDS: readonly IconKind[] = ["chest", "skull", "heart", "boss", "tablet"];
const ROW_SHOWS: Record<number, MapShow> = { [ALL]: "always", [NONE]: "never", [LEFT]: "never", [GAME]: "game" };
const LEFT_BOSSES: UntilBeaten = { alive: "always", unflagged: "never" };
const NO_ENTRIES: ReadonlySet<string> = new Set();
const MINIMAP_FIRST: readonly MapKind[] = ["minimap", "pause"];

const layers = perScreen((on) => ({
  icons: layer(on, { order: ICONS_ORDER }), ticks: layer(TICK_LAYERS[on], { order: TICKS_ORDER }),
}));
const sent: Record<MapKind, Sent> = { pause: { icons: "[]", ticks: "[]" }, minimap: { icons: "[]", ticks: "[]" } };
const NOTHING_DRAWN: Drawn = { page: "", icons: [], refused: false };
const nothingDrawn = (): Record<MapKind, Drawn> => ({ pause: NOTHING_DRAWN, minimap: NOTHING_DRAWN });
let drawn = nothingDrawn();
const nothingMarked = () => perScreen((): Marked => ({ page: "", entries: NO_ENTRIES }));
let modShown = nothingMarked(), gameShown = nothingMarked();
const answering = perScreen(() => false);
const passes = new Map<MapKind, Pass>();
const due = new Set<MapKind>();
const overridden = new Map<string, Rule>();
let totalsSent: boolean | null = null;
let overriding = true;
let overridesDue = true;
let pinned = pinnedIds();
let sinceCheck = 0;

const MARKER_ID = /^(\w+)\/(\d+)$/;

export function markerThing(layerName: string, id: string): { page: string; thing: Thing } | null {
  const mine = SCREENS.some((on) => layerName === on || layerName === TICK_LAYERS[on]);
  const found = mine ? MARKER_ID.exec(id) : null;
  const thing = found ? thingsOn(found[1])[Number(found[2])] : undefined;
  return found && thing ? { page: found[1], thing } : null;
}

function markDue(screens: readonly MapKind[]) {
  for (const on of screens)
    due.add(on);
  if (screens.length)
    overridesDue = true;
}

const redo = () => markDue(SCREENS);
const drawnPage = (on: MapKind) => (on === "pause" && !isUp(on) ? pageOn("minimap") || pageOn(on) : pageOn(on));

function markerAt(t: Thing, n: number, page: string, on: MapKind, look: Look): MapMarkerSpec {
  return { id: `${page}/${n}`, at: { page, xz: t.xz }, ...onFloor(t.floor), icon: look.icon,
    ...(look.done ? { done: look.done } : {}), scale: look.scale[SCREEN_INDEX[on]],
    show: { pause: on === "pause", minimap: on === "minimap" } };
}

function draw(pass: Pass, t: Thing, marker: MapMarkerSpec) {
  pass.icons.push(marker);
  pass.entries.add(t.entry);
}

function place(on: MapKind, pass: Pass, t: Thing, n: number) {
  const page = pass.seen.page, [plain, done] = shownOn(on, t.rec, pass.seen, pinned.has(t.rec.id));
  if (t.rec.kind === "place") {
    if (done)
      draw(pass, t, markerAt(t, n, page, on, LOOKS.placeTick));
    return;
  }
  const look = LOOKS.kinds[t.rec.kind];
  if (!look || !(plain || done))
    return;
  draw(pass, t, { ...markerAt(t, n, page, on, look), state: done ? "done" : "todo" });
  if (done && look.tick)
    pass.ticks.push(markerAt(t, n, page, on, LOOKS.tick));
}

const entriesOf = (icons: readonly GameIcon[], wanted: (g: GameIcon) => boolean): ReadonlySet<string> =>
  new Set(icons.flatMap((g) => (wanted(g) ? gameIconEntry(g) ?? [] : [])));

const answersFor = (on: MapKind, page: string) =>
  isUp(on) && (on === "pause" || !isOpen("pause") || pageOn("pause") !== page);

function begin(on: MapKind) {
  due.delete(on);
  const page = drawnPage(on), things = page ? thingsOn(page) : [];
  readPlacements(things.flatMap((t) => placementsOf(t.rec)));
  if (answersFor(on, page))
    gameShown[on] = { page, entries: entriesOf(page ? gameIcons(page) : [], (g) => g.shown) };
  passes.set(on, { seen: { page }, things, at: 0, icons: [], ticks: [], entries: new Set() });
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
    modShown[on] = { page: pass.seen.page, entries: pass.entries };
}

export const drawnOn = (on: MapKind): Drawn => drawn[on];
export const iconDrawn = (on: MapKind, page: string, entry: string) =>
  [modShown[on], gameShown[on]].some((s) => s.page === page && s.entries.has(entry));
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
    if (overridden.get(id)?.show !== rule.show && overrideAs(rule, rule.show))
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
  let budget = THINGS_PER_FRAME;
  for (const on of isUp("minimap") && !isUp("pause") ? MINIMAP_FIRST : SCREENS) {
    if (!passes.has(on) && due.has(on))
      begin(on);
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
whenData(redo);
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
  if (!isOwnPlacement(ev.id))
    return;
  placementChecked(ev.id, ev.resets);
  redo();
});
checksReset.on(() => {
  forgetPlacements();
  redo();
});
granted.on(redo);
