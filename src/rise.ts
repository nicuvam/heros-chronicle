import type { Draw } from "longshot/ui";
import { measure, strokes, write, type Stroke } from "./font.ts";
import { TINT } from "./theme.ts";

export const RISE_SHOWN_M = 2, RISE_KEPT_M = 1;
const CHEVRON_W_EM = 0.58, CHEVRON_H_EM = 0.26, CHEVRONS_APART_EM = 0.3;
const GAP_EM = 0.22, STROKE_EM = 0.09, STROKE_LEAST_PX = 2, MIDDLE_EM = 0.36;

export function drawRise(d: Draw, rise: number, words: string, centre: number, baseline: number, px: number) {
  const mid = baseline - MIDDLE_EM * px, width = Math.max(STROKE_LEAST_PX, STROKE_EM * px);
  const chevron = CHEVRON_W_EM * px, x = centre - (chevron + GAP_EM * px + measure(words, px)) / 2;
  const cx = x + chevron / 2, tip = (rise > 0 ? -1 : 1) * CHEVRON_H_EM * px / 2;
  const lines: Stroke[] = [-1, 1].map((side) => {
    const y = mid + side * CHEVRONS_APART_EM * px / 2;
    return { points: [[cx - chevron / 2, y - tip], [cx, y + tip], [cx + chevron / 2, y - tip]], tint: TINT.accent };
  });
  strokes(d, lines, width);
  write(d, words, x + chevron + GAP_EM * px, baseline, px, TINT.accent);
}
