import type { Frame } from "longshot";
import { listen } from "longshot/hooks";
import { pad } from "longshot/input";
import { PAGES, POINTER } from "./data.ts";
import { readView } from "./game-memory.ts";
import { drawCrosshair, drawNavi, stepDue } from "./glow.ts";
import { clamp, fitScreen, hudSize } from "./hud.ts";
import { SLOTS_REREAD_FRAMES } from "./limits.ts";
import { AREA_SHOWN, pageOf } from "./mapscreen.ts";
import { masterOn } from "./master.ts";
import { closeMouse, followCursor, mouseIsOn, mouseLeads, openMouse, stickLeads, takeClick,
  wheelTurns } from "./mouse.tsx";
import { MARKS_MAP } from "./option-list.ts";
import { pinMarksOn } from "./options.ts";
import { followTexts, forgetPanels, setPromptFace, showPanel } from "./panel.tsx";
import { redrawCrosshair, redrawOverlay, showLight } from "./overlay.tsx";
import { isPinned, pinnedOn, pinsVersion, togglePin } from "./pins.ts";
import { gamePaused, iconsOf, isMinimap, mapScreens, onPageSetup, onPauseChange } from "./screens.ts";
import { locateSlot, slotsAt, type Slot } from "./slots.ts";

type Candidate = { key: string; entry: string; x: number; y: number };

const CROSSHAIR_SPEED = 700;
const STICK_DEAD_ZONE = 0.2, HOVER_RADIUS = POINTER.reach, SCREEN_EDGE = 4;
const NAME_READ_FRAMES = 3, ICONS_DRAWN_WITHIN = 2;
const SLOT_MOVED_PX = 0.25, CANDIDATE_MOVED_PX = 0.01;

const iconsDrawnAt = new Map<number, number>();
let pointerOff = false;
let iconUpdates: ReturnType<typeof listen> | null = null;
let now = 0;
let pageSetups = 0;
let page = "";
let mapScreen = 0;
let nameFrames = 0;
let slotList: Slot[] = [];
let fullAt = -SLOTS_REREAD_FRAMES;
let candidates: Candidate[] = [];
let candidatesAt = 0;
let px = -1, py = -1;
let confirmWasDown = true;
let shown = false;
let clock = 0, drawnAt = -1;
let drawnPin = "", drawnCandidates = -1, drawnCrosshair = "";
let naviSpots: Candidate[] = [];
let windowWorkLastFrame = false;

function hearIconUpdatesWhilePaused() {
  if (gamePaused() && !iconUpdates && !pointerOff) {
    iconUpdates = listen("iconUpdate", (args) => {
      iconsDrawnAt.set(Number(args.icons), now);
    });
  } else if (!gamePaused() && iconUpdates) {
    stopIconUpdates();
  }
}

function stopIconUpdates() {
  iconUpdates?.off();
  iconUpdates = null;
  iconsDrawnAt.clear();
}

onPageSetup(() => {
  pageSetups++;
});
onPauseChange(hearIconUpdatesWhilePaused);
hearIconUpdatesWhilePaused();

function iconsDrawnLately(icons: number): boolean {
  return (iconsDrawnAt.get(icons) ?? -Infinity) >= now - ICONS_DRAWN_WITHIN;
}

function areaMapShown(screen: number): boolean {
  return readView(screen + AREA_SHOWN, 1)?.getUint8(0) === 1;
}

function pauseMap(): number {
  if (!gamePaused())
    return 0;
  for (const s of mapScreens())
    if (isMinimap(s) === false && iconsDrawnLately(iconsOf(s)) && areaMapShown(s))
      return s;
  return 0;
}

function readSlots(screen: number) {
  const icons = iconsOf(screen);
  slotList = icons ? slotsAt(icons, page).filter(locateSlot) : [];
}

function shifted(s: Slot): boolean {
  const x = s.x, y = s.y;
  return !locateSlot(s) || Math.abs(s.x - x) > SLOT_MOVED_PX || Math.abs(s.y - y) > SLOT_MOVED_PX;
}

function slotsMoved(): boolean {
  if (!slotList.length || (!shifted(slotList[0]) && !shifted(slotList[slotList.length - 1])))
    return false;
  for (const s of slotList)
    locateSlot(s);
  return true;
}

function makeCandidates() {
  const next = slotList.map((s) => ({ key: s.key, entry: s.entry, x: s.x, y: s.y }));
  if (next.length === candidates.length && next.every((c, k) => c.key === candidates[k].key &&
      Math.abs(c.x - candidates[k].x) < CANDIDATE_MOVED_PX && Math.abs(c.y - candidates[k].y) < CANDIDATE_MOVED_PX))
    return;
  candidates = next;
  candidatesAt++;
}

function onDungeonMap(): boolean {
  return !!PAGES[page]?.floors.length;
}

function hide() {
  if (shown)
    redrawOverlay(() => {});
  if (drawnCrosshair) {
    redrawCrosshair(() => {});
    drawnCrosshair = "";
  }
  showLight(null, clock);
  shown = false;
  drawnCandidates = -1;
  clock = 0;
  drawnAt = -1;
  confirmWasDown = true;
  showPanel("", null, page, false, false);
  forgetPanels();
  closeMouse();
  mapScreen = 0;
  page = "";
  slotList = [];
  candidates = [];
}

function followPage(screen: number): boolean {
  let full = fitScreen();
  if (screen !== mapScreen || pageSetups) {
    mapScreen = screen;
    pageSetups = 0;
    nameFrames = NAME_READ_FRAMES;
  }
  const due = now - fullAt >= SLOTS_REREAD_FRAMES, readingName = nameFrames > 0;
  if (readingName || due) {
    nameFrames = Math.max(0, nameFrames - 1);
    const name = pageOf(screen);
    if (name !== page) {
      page = name;
      full = true;
      forgetPanels();
    }
    followTexts();
  }
  let candidatesMoved: boolean;
  if (full || due) {
    readSlots(screen);
    fullAt = now;
    candidatesMoved = true;
  } else {
    candidatesMoved = slotsMoved();
  }
  if (candidatesMoved)
    makeCandidates();
  return full || candidatesMoved || readingName;
}

function hovered(nothingUnder: boolean): Candidate | null {
  if (nothingUnder)
    return null;
  let hover: Candidate | null = null, best = HOVER_RADIUS;
  for (const c of candidates) {
    const d = Math.hypot(c.x - px, c.y - py);
    if (d < best) {
      best = d;
      hover = c;
    }
  }
  return hover;
}

function confirmPressed(down: boolean): boolean {
  const pressed = down && !confirmWasDown;
  confirmWasDown = down;
  return pressed;
}

function drawHighlights(hover: Candidate | null, pinned: string[], withCrosshair: boolean, dt: number,
  animate: boolean) {
  const marks = pinMarksOn(MARKS_MAP);
  const pinKey = `${page}|${pinsVersion()}|${marks}`;
  const crosshair = withCrosshair ? `${Math.round(px)}|${Math.round(py)}` : "";
  clock += dt;
  showLight(hover, clock);
  const samePins = pinKey === drawnPin && candidatesAt === drawnCandidates;
  if (!samePins) {
    const pinnedHere = new Set(marks ? pinned : []);
    naviSpots = candidates.filter((c) => pinnedHere.has(c.entry));
  }
  if (crosshair !== drawnCrosshair) {
    drawnCrosshair = crosshair;
    redrawCrosshair((d) => {
      if (withCrosshair)
        drawCrosshair(d, px, py);
    });
  }
  if (samePins && !(animate && naviSpots.length && stepDue(clock, drawnAt)))
    return;
  drawnPin = pinKey;
  drawnCandidates = candidatesAt;
  drawnAt = clock;
  redrawOverlay((d) => {
    for (const c of naviSpots)
      drawNavi(d, c.x, c.y, clock, "map");
  });
}

export function updatePointer({ frame, dt }: Frame) {
  now = frame;
  const screen = masterOn() ? pauseMap() : 0;
  if (!screen) {
    if (shown || mapScreen)
      hide();
    pageSetups = 0;
    return;
  }
  const pageReadNow = followPage(screen);
  if (px < 0) {
    px = hudSize.width / 2;
    py = hudSize.height / 2;
  }
  const st = pad.state();
  const mousePoints = st.device === "keyboard" && mouseIsOn();
  setPromptFace(mousePoints ? "mouse" : null);
  const tilt = (v: number) => (!mousePoints && Math.abs(v) > STICK_DEAD_ZONE ? v : 0);
  const lx = tilt(st.right.x), ly = tilt(st.right.y);
  wheelTurns(dt, onDungeonMap());
  const cursor = followCursor();
  if (cursor.moved && cursor.at) {
    px = cursor.at.x;
    py = cursor.at.y;
  }
  if (lx || ly)
    stickLeads();
  px = clamp(px + lx * CROSSHAIR_SPEED * dt, SCREEN_EDGE, hudSize.width - SCREEN_EDGE);
  py = clamp(py - ly * CROSSHAIR_SPEED * dt, SCREEN_EDGE, hudSize.height - SCREEN_EDGE);

  const hover = hovered(mouseLeads() && !cursor.at);
  const clicked = takeClick();
  const pinClick = confirmPressed(!mousePoints && st.buttons.a) || clicked;
  if (pinClick && hover)
    togglePin(hover.entry, page);
  const mine = pinnedOn(page);
  const last = mine.length ? candidates.find((c) => c.entry === mine[mine.length - 1]) ?? null : null;
  const show = hover ?? last;
  const prepared = showPanel(show ? show.key : "", show ? show.entry : null, page, !!show && isPinned(show.entry, page),
    !pageReadNow && !windowWorkLastFrame);
  shown = true;
  const windowWork = !prepared && openMouse(onDungeonMap());
  windowWorkLastFrame = windowWork;
  drawHighlights(hover, mine, !mousePoints && !mouseLeads(), dt, !prepared && !windowWork);
}

export function switchPointerOff() {
  pointerOff = true;
  stopIconUpdates();
  hide();
}
