import { paused, state } from "longshot/game";
import { listen } from "longshot/hooks";
import { cached } from "./cached.ts";
import { pointerAt, readView } from "./game-memory.ts";
import { ICONS, IS_MINIMAP, isMapScreen, pageOf } from "./mapscreen.ts";
import { signal } from "./signal.ts";

type Minimap = { screen: number; icons: number; page: string };

const latestFirst: number[] = [];
const kindsThisFrame = new Map<number, boolean | null>();
const pageSetUp = signal<number>();
const screenGone = signal<number>();
const pauseChanged = signal();
let minimapThisFrame: Minimap | null | undefined;
let isPaused = state().mode === "paused";

listen("pageSetup", (args) => {
  const screen = Number(args.screen);
  unlist(screen);
  latestFirst.unshift(screen);
  pageSetUp.emit(screen);
});

paused.on((e) => {
  isPaused = e.game;
  pauseChanged.emit();
});

export function onPageSetup(listener: (screen: number) => void) {
  pageSetUp.on(listener);
}

export function onScreenGone(listener: (screen: number) => void) {
  screenGone.on(listener);
}

export function onPauseChange(listener: () => void) {
  pauseChanged.on(listener);
}

export function gamePaused(): boolean {
  return isPaused;
}

export function readScreensAfresh() {
  kindsThisFrame.clear();
  minimapThisFrame = undefined;
  for (let i = latestFirst.length - 1; i >= 0; i--) {
    const screen = latestFirst[i];
    if (!isMapScreen(screen)) {
      unlist(screen);
      screenGone.emit(screen);
    }
  }
}

export function mapScreens(): readonly number[] {
  return latestFirst;
}

function unlist(screen: number) {
  const i = latestFirst.indexOf(screen);
  if (i >= 0)
    latestFirst.splice(i, 1);
  kindsThisFrame.delete(screen);
  minimapThisFrame = undefined;
}

function minimapByte(screen: number): boolean | null {
  const v = readView(screen + IS_MINIMAP, 1);
  return v ? v.getUint8(0) !== 0 : null;
}

export function isMinimap(screen: number): boolean | null {
  return cached(kindsThisFrame, screen, minimapByte);
}

export function iconsOf(screen: number): number {
  return pointerAt(screen + ICONS);
}

function findMinimap(): Minimap | null {
  for (const screen of latestFirst) {
    const icons = isMinimap(screen) ? iconsOf(screen) : 0;
    if (icons)
      return { screen, icons, page: pageOf(screen) };
  }
  return null;
}

export function minimapNow(): Minimap | null {
  if (minimapThisFrame === undefined)
    minimapThisFrame = findMinimap();
  return minimapThisFrame;
}
