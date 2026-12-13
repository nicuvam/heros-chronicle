import { screen } from "longshot/ui";

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; hw: number; hh: number };
export type Edges = { l: number; r: number; t: number; b: number };

export const LAYOUT = { width: 3840, height: 2160 } as const;
const size = { width: 1920, height: 1080 };
export const hudSize: Readonly<typeof size> = size;
let layoutScale = size.width / LAYOUT.width;

export function fitScreen(): boolean {
  const sc = screen();
  if (!sc || (sc.width / sc.scale === size.width && sc.height / sc.scale === size.height))
    return false;
  size.width = sc.width / sc.scale;
  size.height = sc.height / sc.scale;
  layoutScale = Math.min(size.width / LAYOUT.width, size.height / LAYOUT.height);
  return true;
}

export const toHudX = (layoutX: number) => size.width / 2 + layoutScale * layoutX;
export const toHudY = (layoutY: number) => size.height / 2 - layoutScale * layoutY;

export function onScreen(b: Box): Edges {
  return { l: toHudX(b.x - b.hw), r: toHudX(b.x + b.hw), t: toHudY(b.y + b.hh), b: toHudY(b.y - b.hh) };
}

export const clamp = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));
