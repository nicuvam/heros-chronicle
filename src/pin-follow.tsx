import type { Frame, GameState } from "longshot";
import { mapLoaded, state as gameState } from "longshot/game";
import { action } from "longshot/input";
import { state as playerState } from "longshot/player";
import { save } from "longshot/storage";
import { Box, Canvas, createCanvas, mount, styles, World, type CanvasHandle, type Mounted } from "longshot/ui";
import { areaNameShows } from "./area-name.ts";
import { areaLine } from "./areas.ts";
import { cached } from "./cached.ts";
import { blockLine } from "./describe.ts";
import { wrap } from "./font.ts";
import { PIN_RECHECK_FRAMES } from "./limits.ts";
import { debug } from "./log.ts";
import { masterOn, onMaster } from "./master.ts";
import { naviSay } from "./navi-voice.ts";
import { MORE_PX, notice } from "./notice.tsx";
import { HINTS_ARRIVE, HINTS_BOTH, HINTS_NEAR } from "./option-list.ts";
import { choiceOf, isOn, onOpt } from "./options.ts";
import { pictureOf } from "./pictures.tsx";
import { forgetTexts, guide, hasHeight, hasInfo, infoOf, inZone, NO_GUIDE, type Guide, type Info }
  from "./pin-guide.ts";
import { hidePinList, pinListHidden, showPinList } from "./pin-list.tsx";
import { anyPins, currentPins, unpin, type Pin } from "./pins.ts";
import { drawRise } from "./rise.ts";
import { gamePaused, inPlay } from "./paused.ts";
import { onMap } from "./shown.ts";
import { blocked, canBeDone, isDone } from "./status.ts";
import { needsLine, note, textOrEmpty, textsVersion } from "./texts.ts";

type NoticeReason = "near" | "reached" | "done";
type Marker = { mounted: Mounted; rise: CanvasHandle; said: string };
type PinState = { undoneWhenPinned?: boolean; far: boolean; naviArmed: boolean; zoneVisited: boolean; warn?: string;
  onMap?: boolean };

const NAVI_CALL_M = 30, NAVI_REARM_M = 45;
const MARKER_RANGE_M = 40;
const MARKER_RISE_M = 1.6;
const MARKER_SIZE = 56;
const RISE_W = 240, RISE_H = 32, RISE_PX = 22, RISE_BASELINE = 24;
const BOSS_ARENA_MAP = /Stage$/;
const HINT_W = 760, HINT_LINES = 4;

const markerStyles = styles({
  mark: { size: { width: MARKER_SIZE, height: MARKER_SIZE } },
  stack: { flexDirection: "column", alignItems: "center" },
  rise: { size: { width: RISE_W, height: RISE_H } },
});
const progress = new WeakMap<Pin, PinState>();
const markers = new Map<string, Marker>();
let listWanted = true;
let listWhy = "";
let loadedSaveMapAhead = false;
let textsIn = textsVersion();
let toSay: { why: NoticeReason; i: Info } | null = null;

function marker(i: Info, show: boolean, g: Guide) {
  const m = markers.get(i.key);
  if (!show || !isOn("pins_marker") || !i.world || !hasHeight(i.world)) {
    if (m) {
      m.mounted.unmount();
      markers.delete(i.key);
    }
    return;
  }
  const kept = m ?? mountMarker(i, i.world);
  drawMarkerRise(kept, g);
}

function mountMarker(i: Info, w: number[]): Marker {
  const rise = createCanvas();
  const mounted = mount(
    <World at={{ x: w[0], y: w[1], z: w[2] }} offset={{ x: 0, y: MARKER_RISE_M, z: 0 }}
      maxDistance={MARKER_RANGE_M} occlude="fade">
      <Box style={markerStyles.stack}>
        {pictureOf(i, markerStyles.mark)}
        <Canvas canvas={rise} style={markerStyles.rise} />
      </Box>
    </World>, { surface: "world" });
  const m = { mounted, rise, said: "" };
  markers.set(i.key, m);
  return m;
}

function drawMarkerRise(m: Marker, g: Guide) {
  const said = `${Math.sign(g.rise)}|${g.riseWords}`;
  if (said === m.said)
    return;
  m.said = said;
  m.rise.redraw((d) => {
    if (g.rise)
      drawRise(d, g.rise, g.riseWords, RISE_W / 2, RISE_BASELINE, RISE_PX);
  });
}

function noticeCarriesHint(why: NoticeReason): boolean {
  const m = choiceOf("pin_hints");
  return m === HINTS_BOTH || (why === "near" && m === HINTS_NEAR) || (why === "reached" && m === HINTS_ARRIVE);
}

function hintLines(i: Info): string[] {
  const texts = i.row ? [note(i.row.id, "h"), needsLine(i.row.id)] : [];
  return texts.filter(Boolean).flatMap((text) => wrap(text, MORE_PX, HINT_W)).slice(0, HINT_LINES);
}

function say(why: NoticeReason, i: Info) {
  toSay = { why, i };
}

function saidWaiting(): boolean {
  if (!toSay)
    return false;
  const { why, i } = toSay;
  toSay = null;
  const total = why !== "near" && i.row ? areaLine(i.page, i.row.kind) : "";
  notice(textOrEmpty(`map.notice.${why}.t`), textOrEmpty(`map.notice.${why}.l`, { name: i.title }), i,
    [...(total ? [total] : []), ...(noticeCarriesHint(why) ? hintLines(i) : [])]);
  return true;
}

const freshState = (): PinState => ({ far: false, naviArmed: true, zoneVisited: false });

function stateOf(p: Pin): PinState {
  return cached(progress, p, freshState);
}

function forgetOnMap() {
  for (const p of currentPins())
    stateOf(p).onMap = undefined;
}

function unpinFor(p: Pin, why: string) {
  unpin(p);
  debug(`${p.row} (${p.page}): ${why}, unpinned`);
}

function unpinAuto(p: Pin, i: Info, why: "reached" | "done") {
  unpin(p);
  say(why, i);
  debug(`${p.row} ${why}: unpinned`);
}

function doneSincePinned(s: PinState, i: Info): boolean {
  return isOn("pins_auto") && !!s.undoneWhenPinned && !!i.row && isDone(i.row);
}

function pinShown(s: PinState, i: Info, n: number): boolean {
  if (s.onMap === undefined || n % PIN_RECHECK_FRAMES === 0)
    s.onMap = onMap(i.row, i.page);
  return s.onMap;
}

function pinWarn(s: PinState, i: Info, n: number): string {
  if (s.warn !== undefined && n % PIN_RECHECK_FRAMES !== 0)
    return s.warn;
  const b = s.undoneWhenPinned && i.row && !isDone(i.row) ? blocked(i.row) : null;
  s.warn = b && i.row ? blockLine(i.row, b) : "";
  return s.warn;
}

function arrived(p: Pin, s: PinState, i: Info, g: Guide): boolean {
  if (g.distance > i.arriveWithin)
    s.far = true;
  if (g.distance >= i.arriveWithin || !s.far)
    return false;
  s.far = false;
  naviSay("navi_arrive");
  if (isOn("pins_auto")) {
    unpinAuto(p, i, "reached");
    return true;
  }
  if (noticeCarriesHint("reached"))
    say("reached", i);
  return false;
}

function callNavi(s: PinState, i: Info, g: Guide) {
  if (!Number.isFinite(g.distance))
    return;
  if (g.distance < NAVI_CALL_M && s.naviArmed) {
    s.naviArmed = false;
    if (naviSay("navi_near") || noticeCarriesHint("near"))
      say("near", i);
  } else if (g.distance > NAVI_REARM_M) {
    s.naviArmed = true;
  }
}

function followPin(p: Pin, s: PinState, k: number, i: Info, g: Guide, st: GameState, n: number): boolean {
  const zone = inZone(i, st, n);
  if (zone) {
    s.zoneVisited = true;
  } else if (zone === false && s.zoneVisited && !BOSS_ARENA_MAP.test(st.map ?? "")) {
    unpinFor(p, "Link left its zone");
    return false;
  }
  if (arrived(p, s, i, g))
    return false;
  callNavi(s, i, g);
  if (n % PIN_RECHECK_FRAMES === k && doneSincePinned(s, i)) {
    unpinAuto(p, i, "done");
    return false;
  }
  return true;
}

export function updatePins({ frame: n }: Frame) {
  if (saidWaiting())
    return;
  const busy = !currentPins().every(hasInfo);
  if (!anyPins() && !markers.size && pinListHidden())
    return;
  if (n % PIN_RECHECK_FRAMES === 0 && textsVersion() !== textsIn) {
    textsIn = textsVersion();
    forgetTexts();
  }
  const st = gameState();
  const inMap = inPlay(st.mode) && !loadedSaveMapAhead;
  const play = inMap && st.mode === "play" && !gamePaused();
  const me = play ? playerState()?.position : undefined;
  const rows: Info[] = [], guides: Guide[] = [], warns: string[] = [];
  const seen = new Set<string>();
  for (const [k, p] of (masterOn() ? currentPins() : []).entries()) {
    const i = infoOf(p), s = stateOf(p);
    if (inMap && !pinShown(s, i, n + k)) {
      if (play && doneSincePinned(s, i))
        unpinAuto(p, i, "done");
      else
        unpinFor(p, "its icon is off the map");
      return;
    }
    if (play && s.undoneWhenPinned === undefined)
      s.undoneWhenPinned = !!i.row && canBeDone(i.row) && !isDone(i.row);
    const g = play ? guide(i, st, me) : NO_GUIDE;
    seen.add(i.key);
    rows.push(i);
    guides.push(g);
    warns.push(play ? pinWarn(s, i, n + k) : "");
    marker(i, play && g.distance < MARKER_RANGE_M, g);
    if (play && !followPin(p, s, k, i, g, st, n))
      return;
  }
  for (const [key, m] of markers)
    if (!seen.has(key)) {
      m.mounted.unmount();
      markers.delete(key);
    }
  const naming = areaNameShows(st.mode);
  const why = !play ? `not in play (mode ${st.mode}, paused ${gamePaused()}, a save's map ahead ${loadedSaveMapAhead})`
    : !isOn("pins_hud") ? "Pins in a list off" : !listWanted ? "hidden by its key" : !rows.length ? "no pins"
      : busy ? "its pins being read" : toSay ? "a notice first" : naming ? "the area's name first" : "";
  noteListWhy(why);
  if (!play || !isOn("pins_hud") || !listWanted || !rows.length || naming)
    return hidePinList();
  if (!busy && !toSay)
    showPinList(rows, guides, warns);
}

function noteListWhy(why: string) {
  if (why === listWhy)
    return;
  listWhy = why;
  debug(why ? `the pin list not shown: ${why}` : "the pin list shown on screen");
}

export function hidePins() {
  toSay = null;
  hidePinList();
  for (const m of markers.values())
    m.mounted.unmount();
  markers.clear();
}

onOpt(null, forgetOnMap);
save.loaded.on(({ slot }) => {
  loadedSaveMapAhead = slot !== null;
});
mapLoaded.on(() => {
  loadedSaveMapAhead = false;
});
onMaster(forgetOnMap);
action("pins_key").pressed.on(() => {
  listWanted = !listWanted;
  debug(`the pin list ${listWanted ? "shown" : "hidden"}`);
});
