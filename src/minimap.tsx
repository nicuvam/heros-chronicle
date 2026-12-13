import type { Frame } from "longshot";
import { state } from "longshot/game";
import { drawNavi, stepDue } from "./glow.ts";
import { fitScreen, onScreen, type Edges, type Point } from "./hud.ts";
import { layoutPanes, paneBox } from "./mapscreen.ts";
import { masterOn } from "./master.ts";
import { MARKS_MINI } from "./option-list.ts";
import { pinMarksOn } from "./options.ts";
import { overlayShift, redrawOverlay, shiftOverlay } from "./overlay.tsx";
import { anyPins, pinnedOn, pinsVersion } from "./pins.ts";
import { gamePaused, minimapNow } from "./screens.ts";
import { locateSlot, slotsAt, type Slot } from "./slots.ts";

const MINIMAP_REREAD_FRAMES = 30;
const UNSHOWN_PINS_RETRY = 5;
const MOVED_PX = 0.5;
const CLIPS = ["S_MapIcon_00", "S_FieldMini_00", "S_MapTex_00"];

let pins: Slot[] = [];
let readKey = "", readAt = -MINIMAP_REREAD_FRAMES;
let clock = 0, drawnAt = -1, drawing = false;
let drawnSpots: Point[] = [];

function clipOf(screen: number): Edges | null {
  const panes = layoutPanes(screen);
  let clip: Edges | null = null;
  for (const name of CLIPS) {
    const box = paneBox(panes?.get(name) ?? 0);
    if (!box || box.hw < 1 || box.hh < 1)
      continue;
    const c = onScreen(box);
    clip = clip
      ? { l: Math.max(clip.l, c.l), r: Math.min(clip.r, c.r), t: Math.max(clip.t, c.t), b: Math.min(clip.b, c.b) } : c;
  }
  return clip;
}

function erase() {
  if (drawing)
    redrawOverlay(() => {});
  drawing = false;
  drawnSpots = [];
}

export function clearMinimapPins() {
  erase();
  pins = [];
  readKey = "";
}

export function updateMinimapPins({ frame: n, dt }: Frame) {
  const mini = !gamePaused() && state().mode === "play" && masterOn() && pinMarksOn(MARKS_MINI) && anyPins()
    ? minimapNow() : null;
  const mine = mini?.page ? pinnedOn(mini.page) : [];
  if (!mini || !mine.length)
    return clearMinimapPins();
  fitScreen();
  const key = `${mini.page}|${pinsVersion()}`;
  if (key !== readKey || n - readAt >= MINIMAP_REREAD_FRAMES) {
    const fresh = key !== readKey;
    readKey = key;
    readAt = n;
    pins = slotsAt(mini.icons, mini.page).filter((x) => mine.includes(x.entry));
    if (fresh)
      return;
  }
  pins = pins.filter(locateSlot);
  const clip = clipOf(mini.screen);
  const seen = clip ? pins.filter((p) => p.x >= clip.l && p.x <= clip.r && p.y >= clip.t && p.y <= clip.b) : pins;
  clock += dt;
  if (!pins.length)
    readAt = Math.min(readAt, n - MINIMAP_REREAD_FRAMES + UNSHOWN_PINS_RETRY);
  if (!seen.length)
    return erase();
  if (!stepDue(clock, drawnAt) && seen.length === drawnSpots.length) {
    const movedFrom = (by: Point) => seen.some((p, i) =>
      Math.abs(p.x - drawnSpots[i].x - by.x) > MOVED_PX || Math.abs(p.y - drawnSpots[i].y - by.y) > MOVED_PX);
    if (!movedFrom(overlayShift()))
      return;
    const scroll = { x: seen[0].x - drawnSpots[0].x, y: seen[0].y - drawnSpots[0].y };
    if (!movedFrom(scroll))
      return shiftOverlay(scroll);
  }
  drawnAt = clock;
  drawing = true;
  drawnSpots = seen.map((p) => ({ x: p.x, y: p.y }));
  redrawOverlay((d) => {
    for (const p of seen)
      drawNavi(d, p.x, p.y, clock, "mini");
  });
}
