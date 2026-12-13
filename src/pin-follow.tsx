import type { Frame, GameState } from "longshot";
import { state as gameState } from "longshot/game";
import { action } from "longshot/input";
import { state as playerState } from "longshot/player";
import { mount, styles, World, type Mounted } from "longshot/ui";
import { areaLine } from "./areas.ts";
import { cached } from "./cached.ts";
import { blockLine } from "./describe.ts";
import { wrap } from "./font.ts";
import { fitScreen } from "./hud.ts";
import { PIN_RECHECK_FRAMES } from "./limits.ts";
import { debug } from "./log.ts";
import { masterOn, onMaster } from "./master.ts";
import { naviSay } from "./navi-voice.ts";
import { MORE_PX, notice } from "./notice.tsx";
import { HINTS_ARRIVE, HINTS_BOTH, HINTS_NEAR } from "./option-list.ts";
import { choiceOf, isOn, onOpt } from "./options.ts";
import { pictureOf } from "./pictures.tsx";
import { forgetTexts, guide, hasHeight, infoOf, inZone, NO_GUIDE, type Guide, type Info } from "./pin-guide.ts";
import { hidePinList, pinListHidden, showPinList } from "./pin-list.tsx";
import { anyPins, currentPins, unpin, type Pin } from "./pins.ts";
import { blocked } from "./rules.ts";
import { gamePaused } from "./screens.ts";
import { onMap } from "./shown.ts";
import { canBeDone, inPlay, isDone } from "./status.ts";
import { needsLine, note, textOrEmpty, textsVersion } from "./texts.ts";

type NoticeReason = "near" | "reached" | "done";
type PinState = { undoneWhenPinned?: boolean; far: boolean; naviArmed: boolean; zoneVisited: boolean; warn?: string;
  onMap?: boolean };

const NAVI_CALL_M = 30, NAVI_REARM_M = 45;
const MARKER_RANGE_M = 40;
const MARKER_RISE_M = 1.6;
const MARKER_SIZE = 56;
const BOSS_ARENA_MAP = /Stage$/;
const HINT_W = 760, HINT_LINES = 4;

const markerStyles = styles({ mark: { size: { width: MARKER_SIZE, height: MARKER_SIZE } } });
const progress = new WeakMap<Pin, PinState>();
const markers = new Map<string, Mounted>();
let listWanted = true;
let textsIn = textsVersion();

function marker(i: Info, show: boolean) {
  const m = markers.get(i.key);
  if (!show || !isOn("pins_marker") || !i.world || !hasHeight(i.world)) {
    if (m) {
      m.unmount();
      markers.delete(i.key);
    }
    return;
  }
  if (m)
    return;
  markers.set(i.key, mount(
    <World at={{ x: i.world[0], y: i.world[1], z: i.world[2] }} offset={{ x: 0, y: MARKER_RISE_M, z: 0 }}
      maxDistance={MARKER_RANGE_M} occlude="fade">
      {pictureOf(i, markerStyles.mark)}
    </World>, { surface: "world" }));
}

function noticeCarriesHint(why: NoticeReason): boolean {
  const m = choiceOf("pin_hints");
  return m === HINTS_BOTH || (why === "near" && m === HINTS_NEAR) || (why === "reached" && m === HINTS_ARRIVE);
}

function hintLines(i: Info): string[] {
  const texts = i.rec ? [note(i.rec.id, "h"), needsLine(i.rec.id)] : [];
  return texts.filter(Boolean).flatMap((text) => wrap(text, MORE_PX, HINT_W)).slice(0, HINT_LINES);
}

function say(why: NoticeReason, i: Info) {
  const total = why !== "near" && i.rec ? areaLine(i.page, i.rec.kind) : "";
  notice(textOrEmpty(`map.notice.${why}.t`), textOrEmpty(`map.notice.${why}.l`, { name: i.title }), i,
    [...(total ? [total] : []), ...(noticeCarriesHint(why) ? hintLines(i) : [])]);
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
  debug(`${p.entry} (${p.page}): ${why}, unpinned`);
}

function unpinAuto(p: Pin, i: Info, why: "reached" | "done") {
  unpin(p);
  say(why, i);
  debug(`${p.entry} ${why}: unpinned`);
}

function doneSincePinned(s: PinState, i: Info): boolean {
  return isOn("pins_auto") && !!s.undoneWhenPinned && !!i.rec && isDone(i.rec);
}

function pinShown(s: PinState, i: Info, n: number): boolean {
  if (s.onMap === undefined || n % PIN_RECHECK_FRAMES === 0)
    s.onMap = onMap(i.rec, i.page);
  return s.onMap;
}

function pinWarn(s: PinState, i: Info, n: number): string {
  if (s.warn !== undefined && n % PIN_RECHECK_FRAMES !== 0)
    return s.warn;
  const b = s.undoneWhenPinned && i.rec && !isDone(i.rec) ? blocked(i.rec) : null;
  s.warn = b ? blockLine(b) : "";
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
  if (!anyPins() && !markers.size && pinListHidden())
    return;
  if (n % PIN_RECHECK_FRAMES === 0 && textsVersion() !== textsIn) {
    textsIn = textsVersion();
    forgetTexts();
  }
  const st = gameState();
  const play = st.mode === "play" && !gamePaused(), inMap = inPlay(st.mode);
  const me = play ? playerState()?.position : undefined;
  if (play)
    fitScreen();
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
      s.undoneWhenPinned = !!i.rec && canBeDone(i.rec) && !isDone(i.rec);
    const g = play ? guide(i, st, me) : NO_GUIDE;
    seen.add(i.key);
    rows.push(i);
    guides.push(g);
    warns.push(play ? pinWarn(s, i, n + k) : "");
    marker(i, play && g.distance < MARKER_RANGE_M);
    if (play && !followPin(p, s, k, i, g, st, n))
      return;
  }
  for (const [key, m] of markers)
    if (!seen.has(key)) {
      m.unmount();
      markers.delete(key);
    }
  if (!play || !isOn("pins_hud") || !listWanted || !rows.length)
    return hidePinList();
  showPinList(rows, guides, warns);
}

export function hidePins() {
  hidePinList();
  for (const m of markers.values())
    m.unmount();
  markers.clear();
}

onOpt(null, forgetOnMap);
onMaster(forgetOnMap);
action("pins_key").pressed.on(() => {
  listWanted = !listWanted;
  debug(`the pin list ${listWanted ? "shown" : "hidden"}`);
});
