import { press } from "longshot/input";
import { Box, Canvas, List, mount, styles, Window, type Mounted, type PointerEvent } from "longshot/ui";
import { clamp, hudSize, LAYOUT, toHudX, toHudY, type Point } from "./hud.ts";
import { orIfRefused, warn } from "./log.ts";
import { isOn, onOpt } from "./options.ts";

type Rect = { x: number; y: number; w: number; h: number };

const LEAST_WINDOW_PAD = 1, MAX_WINDOW_PAD = 32;
const MENU_TABS_Y = 900, MENU_PROMPTS_Y = -960, FLOOR_LIST_X = -1200, WORLD_MAP_PIC_X = 1400, WORLD_MAP_PIC_Y = -560;
const WHEEL_LIST_HALF = 25000, WHEEL_ROW_PX = 40, LIST_JUMP_ROWS = 1000;
const DRAG_PX = 6, TURN_END_FRAMES = 8, NOTCH_PX = 100, CURSOR_MOVED_PX = 0.5;
const MAX_FLOOR_TAPS = 4, TAP_GAP_S = 0.25, TAP_HOLD_S = 0.075;
const mouseStyles = styles({
  clear: { background: "transparent", border: 0, padding: LEAST_WINDOW_PAD, boxShadow: null },
  area: { size: { width: "100%", height: "100%" }, background: "transparent" },
  layer: { position: "absolute", inset: 0, size: { width: "100%", height: "100%" }, background: "transparent" },
  row: { size: { width: "100%", height: "100%" }, background: "transparent" } });

let mouseOn = isOn("mouse");
let cursor: Point | null = null;
let lastCursor: Point | null = null;
let leads = false;
let clicked = false;
let mouseDown: { x: number; y: number; drag: boolean } | null = null;
const mouseWins: Mounted[] = [];
let shapedFor = "";
let mouseOpen = false;
const winRects: Rect[] = [];
const centredLists = new Set<number>();
const centreDue = new Set<number>();
const listFirst = new Map<number, number>();
const canvasInset = new Map<number, Point>();
let wheelRows = 0;
let turnPx = 0, turnNotches = 0, quietFrames = 0;
let floorTaps = 0, tapWait = 0;
let floorTapsRefused = false;

onOpt("mouse", () => {
  mouseOn = isOn("mouse");
  if (!mouseOn)
    closeMouse();
});

export function mouseIsOn(): boolean {
  return mouseOn;
}

export function mouseLeads(): boolean {
  return leads;
}

export function stickLeads() {
  leads = false;
}

export function takeClick(): boolean {
  const was = clicked;
  clicked = false;
  return was;
}

function sensorRects(dungeon: boolean): Rect[] {
  const at = (lx: number, ly: number) => ({ x: Math.round(toHudX(lx)), y: Math.round(toHudY(ly)) });
  const span = (a: Point, b: Point) => ({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
  const tl = at(dungeon ? FLOOR_LIST_X : -LAYOUT.width / 2, MENU_TABS_Y), br = at(LAYOUT.width / 2, MENU_PROMPTS_Y);
  if (dungeon)
    return [span(tl, br)];
  const cut = at(WORLD_MAP_PIC_X, WORLD_MAP_PIC_Y);
  return [span(tl, { x: br.x, y: cut.y }), span({ x: tl.x, y: cut.y }, { x: cut.x, y: br.y })];
}

function laidOut(i: number, width: number, height: number) {
  const r = winRects[i];
  if (!r)
    return;
  const inset = { x: (r.w - width) / 2, y: (r.h - height) / 2 };
  if (inset.x < 0 || inset.y < 0 || inset.x > MAX_WINDOW_PAD || inset.y > MAX_WINDOW_PAD)
    return;
  canvasInset.set(i, inset);
}

function heardAt(i: number, e: PointerEvent) {
  const r = winRects[i];
  if (!r)
    return;
  if (e.kind === "leave") {
    cursor = null;
    mouseDown = null;
    return;
  }
  const inset = canvasInset.get(i) ?? { x: LEAST_WINDOW_PAD, y: LEAST_WINDOW_PAD };
  const x = r.x + inset.x + e.x, y = r.y + inset.y + e.y;
  cursor = { x, y };
  if (e.kind === "down") {
    mouseDown = { x, y, drag: false };
  } else if (e.kind === "move" && mouseDown && Math.hypot(x - mouseDown.x, y - mouseDown.y) > DRAG_PX) {
    mouseDown.drag = true;
  } else if (e.kind === "up") {
    if (!mouseDown?.drag)
      clicked = true;
    mouseDown = null;
  }
}

function wheelListMoved(i: number, first: number) {
  const was = listFirst.get(i);
  listFirst.set(i, first);
  if (!centredLists.has(i))
    centreDue.add(i);
  else if (was !== undefined && Math.abs(first - was) < LIST_JUMP_ROWS)
    wheelRows += first - was;
}

function sensor(i: number, r: Rect) {
  const centred = centredLists.has(i);
  return (
    <Window title="Zelda Notes Native" titleBar={false} popOut={false} passInput x={r.x} y={r.y} width={r.w}
      height={r.h} style={mouseStyles.clear}>
      <Box style={mouseStyles.area}>
        <List count={centred ? 2 * WHEEL_LIST_HALF : WHEEL_LIST_HALF} follow={centred ? "none" : "end"}
          itemSize={WHEEL_ROW_PX} style={mouseStyles.layer} render={() => <Box style={mouseStyles.row} />}
          onRange={({ first }) => wheelListMoved(i, first)} />
        <Canvas style={mouseStyles.layer} cursor="default" onLayout={(size) => laidOut(i, size.width, size.height)}
          onPointer={(e) => heardAt(i, e)} />
      </Box>
    </Window>);
}

export function closeMouse() {
  cursor = null;
  lastCursor = null;
  leads = false;
  mouseDown = null;
  clicked = false;
  wheelRows = 0;
  turnPx = 0;
  turnNotches = 0;
  floorTaps = 0;
  if (!mouseOpen)
    return;
  mouseOpen = false;
  for (const w of mouseWins)
    w.close();
}

const sameRect = (a: Rect | undefined, b: Rect) => !!a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const unshaped = (rects: Rect[]) => rects.findIndex((r, i) => !mouseWins[i] || !sameRect(winRects[i], r));

function shapeSensor(i: number, r: Rect) {
  winRects[i] = r;
  if (mouseWins[i])
    mouseWins[i].update(sensor(i, r));
  else
    mouseWins[i] = mount(sensor(i, r), { surface: "window", id: `mouse${i}`, open: false, focus: false });
}

export function openMouse(dungeon: boolean): boolean {
  if (!mouseOn)
    return false;
  const shape = `${dungeon}|${hudSize.width}|${hudSize.height}`;
  for (const i of centreDue) {
    centreDue.delete(i);
    centredLists.add(i);
    mouseWins[i]?.update(sensor(i, winRects[i]));
    return true;
  }
  if (shape === shapedFor && mouseOpen)
    return false;
  let made = false;
  const rects = sensorRects(dungeon);
  if (shape !== shapedFor) {
    const i = unshaped(rects);
    if (i >= 0) {
      shapeSensor(i, rects[i]);
      made = true;
    }
    if (unshaped(rects) >= 0)
      return made;
    shapedFor = shape;
    for (let k = rects.length; k < mouseWins.length; k++)
      mouseWins[k].close();
  }
  for (const w of mouseWins.slice(0, rects.length))
    w.open();
  mouseOpen = true;
  return true;
}

export function followCursor(): { at: Point | null; moved: boolean } {
  const at = mouseOn ? cursor : null;
  const moved = !!at && (!lastCursor || Math.abs(at.x - lastCursor.x) > CURSOR_MOVED_PX ||
    Math.abs(at.y - lastCursor.y) > CURSOR_MOVED_PX);
  if (moved)
    leads = true;
  lastCursor = at;
  return { at, moved };
}

function tapFloor() {
  orIfRefused(() => {
    press(floorTaps < 0 ? "dpadUp" : "dpadDown", { seconds: TAP_HOLD_S });
    floorTaps -= Math.sign(floorTaps);
    tapWait = TAP_GAP_S;
  }, (e) => {
    floorTapsRefused = true;
    floorTaps = 0;
    warn("the wheel can't change a dungeon's floor", e);
  });
}

export function wheelTurns(dt: number, dungeon: boolean) {
  if (wheelRows) {
    turnPx += wheelRows * WHEEL_ROW_PX;
    wheelRows = 0;
    quietFrames = 0;
    const notches = Math.round(turnPx / NOTCH_PX);
    const more = notches - turnNotches;
    turnNotches = notches;
    if (more && dungeon && !floorTapsRefused) {
      const reversed = Math.sign(floorTaps) === -Math.sign(more);
      floorTaps = clamp((reversed ? 0 : floorTaps) + more, -MAX_FLOOR_TAPS, MAX_FLOOR_TAPS);
    }
  } else if (turnPx && ++quietFrames >= TURN_END_FRAMES) {
    turnPx = 0;
    turnNotches = 0;
  }
  tapWait = Math.max(0, tapWait - dt);
  if (floorTaps && tapWait <= 0)
    tapFloor();
}
