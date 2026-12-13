import { t } from "longshot/i18n";
import { Box, Canvas, createCanvas, mount, styles, type Draw } from "longshot/ui";
import { drawRays } from "./glow.ts";
import { LAYOUT, type Point } from "./hud.ts";

type Light = { x: number; y: number; scale: number; seconds: number; from: number };

const RAYS_PX = 96, RAYS_BREATH_PX = 10, RAYS_BREATHS_PER_S = 1.2;
const HALF_BREATH_S = 1 / (2 * RAYS_BREATHS_PER_S), RAYS_GROWN = 1 + RAYS_BREATH_PX / RAYS_PX / 2;
const NO_SHIFT: Point = { x: 0, y: 0 };
const overlayStyles = styles({ full: { size: LAYOUT },
  light: { position: "absolute", size: { width: RAYS_PX, height: RAYS_PX } },
  over: { position: "absolute", inset: { left: 0, top: 0 } } });
const overlay = createCanvas(), raysCanvas = createCanvas(), crosshairCanvas = createCanvas();
raysCanvas.redraw((d) => drawRays(d, RAYS_PX / 2, RAYS_PX / 2, RAYS_PX));
const overlayNode = <Canvas canvas={overlay} style={overlayStyles.full} />;
const crosshairNode = <Canvas canvas={crosshairCanvas} style={[overlayStyles.full, overlayStyles.over]} />;
let shift = NO_SHIFT;
let light: Light | null = null;
let breathHalf = -1;

function Highlights(props: { shift: Point; light: Light | null }) {
  const l = props.light;
  return (
    <Box style={overlayStyles.full}>
      {l ? <Canvas key="light" canvas={raysCanvas} style={[overlayStyles.light, {
        inset: { left: l.x - RAYS_PX / 2, top: l.y - RAYS_PX / 2 }, scale: l.scale,
        transition: { scale: { duration: l.seconds, easing: "linear" } },
        enter: { scale: [l.from, 1], duration: l.seconds, easing: "linear" } }]} /> : null}
      <Box key="canvas" style={{ translate: props.shift }}>{overlayNode}</Box>
      {crosshairNode}
    </Box>
  );
}

const highlights = mount(<Highlights shift={shift} light={light} />, { surface: "hud", id: "pointer",
  title: t("hud.pointer"), region: "top-left", margin: 0, hideWithGame: false });

function showHighlights() {
  highlights.update(<Highlights shift={shift} light={light} />);
}

export function redrawOverlay(draw: (d: Draw) => void) {
  if (shift !== NO_SHIFT) {
    shift = NO_SHIFT;
    showHighlights();
  }
  overlay.redraw(draw);
}

export function redrawCrosshair(draw: (d: Draw) => void) {
  crosshairCanvas.redraw(draw);
}

export function overlayShift(): Point {
  return shift;
}

export function shiftOverlay(by: Point) {
  shift = by;
  showHighlights();
}

function breathScale(t: number): number {
  return 1 + RAYS_BREATH_PX / RAYS_PX * Math.abs(((t * RAYS_BREATHS_PER_S) % 1) - 0.5);
}

export function showLight(at: Point | null, clock: number) {
  if (!at) {
    if (light) {
      light = null;
      showHighlights();
    }
    return;
  }
  const half = Math.floor(clock / HALF_BREATH_S);
  if (light && half === breathHalf) {
    if (light.x === at.x && light.y === at.y)
      return;
    light = { ...light, x: at.x, y: at.y };
  } else {
    const scale = half % 2 ? RAYS_GROWN : 1;
    light = { x: at.x, y: at.y, scale, seconds: (half + 1) * HALF_BREATH_S - clock,
      from: light ? light.from : breathScale(clock) / scale };
    breathHalf = half;
  }
  showHighlights();
}
