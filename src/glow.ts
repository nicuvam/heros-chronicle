import type { Draw } from "longshot/ui";
import { NAVI } from "./data.ts";
import { TINT } from "./theme.ts";

type NaviPicture = { src: string; side: number };
export type NaviLook = keyof typeof NAVI.looks;

const ANIMATION_STEP_S = 1 / 20;
export const GOLD = "#ffd860ff";
export const GLOW_SWELL = 0.08;
const GLOW_SWELLS_PER_S = 2;
const RAYS = 16, LONG_RAY = [0.25, 0.41], SHORT_RAY = [0.28, 0.375], RAY_HALF_W = 0.025;
export const NAVI_AT = { x: 17, y: -18 }, NAVI_BOB_PX = 3;
const NAVI_BOB_HZ = 0.9, WING_FLAP_HZ = 2.5;
const CROSSHAIR = { arm: 14, line: 3, dot: 4, color: "#ffffff" } as const;

export const stepDue = (clock: number, drawnAt: number) => clock - drawnAt >= ANIMATION_STEP_S;

const swell = (t: number) => 1 + GLOW_SWELL * ((t * GLOW_SWELLS_PER_S) % 1);

export function drawRays(d: Draw, x: number, y: number, size: number) {
  for (let i = 0; i < RAYS; i++) {
    const turn = 2 * Math.PI * i / RAYS, [from, to] = i % 2 ? SHORT_RAY : LONG_RAY, mid = (from + to) / 2;
    const at = (along: number, across: number): [number, number] => [
      x + size * (along * Math.sin(turn) + across * Math.cos(turn)),
      y - size * (along * Math.cos(turn) - across * Math.sin(turn))];
    d.path({ points: [at(from, 0), at(mid, RAY_HALF_W), at(to, 0), at(mid, -RAY_HALF_W)], closed: true, fill: GOLD });
  }
}

function picture(d: Draw, p: NaviPicture, x: number, y: number, w: number, h = w) {
  d.image(p.src, { x: x - w / 2, y: y - h / 2, w, h, fit: "fill" });
}

export function drawNavi(d: Draw, x: number, y: number, t: number, on: NaviLook) {
  const look = NAVI.looks[on], grown = swell(t), turn = 2 * Math.PI * t;
  picture(d, look.tint, x, y, look.tint.side * grown);
  const nx = x + look.k * NAVI_AT.x, ny = y + look.k * (NAVI_AT.y + NAVI_BOB_PX * Math.sin(NAVI_BOB_HZ * turn));
  const open = NAVI.wingOpenLeast + (1 - NAVI.wingOpenLeast) * Math.abs(Math.cos(WING_FLAP_HZ * turn));
  picture(d, look.glow, nx, ny, look.glow.side * grown);
  picture(d, look.wings, nx, ny, look.wings.side * open, look.wings.side);
  picture(d, look.halo, nx, ny, look.halo.side);
}

export function drawCrosshair(d: Draw, x: number, y: number) {
  const stroke = { color: CROSSHAIR.color, lineWidth: CROSSHAIR.line };
  d.line({ x1: x - CROSSHAIR.arm, y1: y, x2: x + CROSSHAIR.arm, y2: y, ...stroke });
  d.line({ x1: x, y1: y - CROSSHAIR.arm, x2: x, y2: y + CROSSHAIR.arm, ...stroke });
  d.circle({ x, y, r: CROSSHAIR.dot, fill: TINT.state });
}
