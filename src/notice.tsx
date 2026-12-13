import { t } from "longshot/i18n";
import { Box, Canvas, mount, styles, type Draw, type Mounted } from "longshot/ui";
import { measure, write } from "./font.ts";
import { pictureOf, type Picture } from "./pictures.tsx";
import { TINT } from "./theme.ts";

const NOTICE_S = 2.5, CALL_PX = 19, LINE_PX = 30;
export const MORE_PX = 22;
const MORE_LH = 27, MORE_TINT = "#ece2c8", MORE_S = 1.5, TOP_MARGIN = 50;
const PAD_X = 40, PAD_TOP = 10, PAD_BOTTOM = 12, CALL_BASELINE = 22, LINE_BASELINE = 64, RULE_GAP = 14;
const RULE = 40, RULE_SPACE = 12, RULE_TINT = "#c9a04a", DIVIDER_MAX = 460;
const PIC_PX = 40, PIC_GAP = 10;
const HAZE = "#0806031c", HAZE_LAYERS = 8, HAZE_STEP_X = 4, HAZE_STEP_Y = 1.5, HAZE_RADIUS = 30;
const FADE = ["e0", "a0", "60", "30"];
const ns = styles({
  box: { position: "relative", enter: { opacity: [0, 1], translate: { y: -12 }, duration: 0.25, easing: "ease-out" },
    exit: { opacity: 0, duration: 0.3 } },
});
let shown: Mounted | null = null;

function haze(d: Draw, w: number, h: number) {
  for (let k = 0; k < HAZE_LAYERS; k++) {
    const x = k * HAZE_STEP_X, y = k * HAZE_STEP_Y;
    d.rect({ x, y, w: w - 2 * x, h: h - 2 * y, radius: Math.max(8, HAZE_RADIUS - 2 * y), fill: HAZE });
  }
}

function fadingRule(d: Draw, from: number, dir: 1 | -1, y: number) {
  const step = RULE / FADE.length;
  FADE.forEach((a, k) => d.line({ x1: from + dir * k * step, y1: y, x2: from + dir * (k + 1) * step, y2: y,
    color: `${RULE_TINT}${a}`, lineWidth: 1 }));
}

export function notice(call: string, line: string, picture: Picture = {}, more: string[] = []) {
  const callW = measure(call, CALL_PX, true), lineW = measure(line, LINE_PX, true);
  const pic = pictureOf(picture, { size: { width: PIC_PX, height: PIC_PX } });
  const picW = pic ? PIC_PX + PIC_GAP : 0, rowW = picW + lineW;
  const moreW = Math.max(0, ...more.map((m) => measure(m, MORE_PX)));
  const w = Math.ceil(Math.max(callW + 2 * (RULE + RULE_SPACE), rowW, moreW)) + 2 * PAD_X;
  const ruleY = LINE_BASELINE + RULE_GAP;
  const h = PAD_TOP + (more.length ? ruleY + 6 + MORE_LH * more.length : LINE_BASELINE) + PAD_BOTTOM;
  const mid = w / 2, rowX = mid - rowW / 2, picTop = PAD_TOP + LINE_BASELINE - 11 - PIC_PX / 2;
  shown?.unmount();
  shown = mount(
    <Box style={[ns.box, { size: { width: w, height: h } }]}>
      <Canvas style={{ position: "absolute", inset: { left: 0, top: 0 }, size: { width: w, height: h } }}
        onDraw={(d) => {
          haze(d, w, h);
          const callY = PAD_TOP + CALL_BASELINE;
          write(d, call, mid - callW / 2, callY, CALL_PX, TINT.accent, true);
          fadingRule(d, mid - callW / 2 - RULE_SPACE, -1, callY - 7);
          fadingRule(d, mid + callW / 2 + RULE_SPACE, 1, callY - 7);
          write(d, line, rowX + picW, PAD_TOP + LINE_BASELINE, LINE_PX, TINT.title, true);
          if (!more.length)
            return;
          const half = Math.min(Math.max(rowW, moreW), DIVIDER_MAX) / 2 - RULE, y = PAD_TOP + ruleY;
          d.line({ x1: mid - half, y1: y, x2: mid + half, y2: y, color: `${RULE_TINT}${FADE[0]}`, lineWidth: 1 });
          fadingRule(d, mid - half, -1, y);
          fadingRule(d, mid + half, 1, y);
          more.forEach((m, k) => write(d, m, mid - measure(m, MORE_PX) / 2, PAD_TOP + ruleY + 6 + MORE_LH * (k + 1),
            MORE_PX, MORE_TINT));
        }} />
      {pic ? <Box style={{ position: "absolute", inset: { left: rowX, top: picTop } }}>{pic}</Box> : null}
    </Box>, { surface: "hud", id: "notice", title: t("hud.notice"), region: "top", margin: TOP_MARGIN,
      for: NOTICE_S + MORE_S * more.length, hideWithGame: true });
}
