import type { Frame, MapKind } from "longshot";
import { Box, Canvas, createCanvas, MapAnchor, mount } from "longshot/ui";
import { NAVI } from "./data.ts";
import { drawNavi, GLOW_SWELL, NAVI_AT, NAVI_BOB_PX, type NaviLook, stepDue } from "./glow.ts";
import { MAX_PINS } from "./limits.ts";
import { isUp, pageOn, perScreen, SCREENS } from "./map-screens.ts";
import { drawnSpotOf, iconDrawn } from "./markers.ts";
import { masterOn } from "./master.ts";
import { MARKS_MAP, MARKS_MINI } from "./option-list.ts";
import { pinMarksOn } from "./options.ts";
import { currentPins } from "./pins.ts";
import { onFloor, type Spot } from "./things.ts";

type Shown = { page: string; spots: Spot[] };

const LOOK: Record<MapKind, NaviLook> = { pause: "map", minimap: "mini" };
const MARKS: Record<MapKind, number> = { pause: MARKS_MAP, minimap: MARKS_MINI };

function sideOf(look: NaviLook): number {
  const l = NAVI.looks[look], grown = 1 + GLOW_SWELL;
  const body = l.k * (Math.max(Math.abs(NAVI_AT.x), Math.abs(NAVI_AT.y)) + NAVI_BOB_PX) + l.glow.side * grown / 2;
  return 2 * Math.ceil(Math.max(l.tint.side * grown / 2, body));
}

const SIDES = perScreen((kind) => sideOf(LOOK[kind]));
const canvases = perScreen(() => Array.from({ length: MAX_PINS }, () => createCanvas()));

function NaviPins(props: { kind: MapKind; shown: Shown }) {
  const side = SIDES[props.kind];
  return (
    <Box>
      {props.shown.spots.map((s, k) => (
        <MapAnchor key={`${k}`} at={{ page: props.shown.page, xz: s.xz }} {...onFloor(s.floor)}>
          <Canvas canvas={canvases[props.kind][k]} style={{ size: { width: side, height: side } }} />
        </MapAnchor>
      ))}
    </Box>
  );
}

const nothing: Shown = { page: "", spots: [] };
const roots = perScreen((kind) => mount(<NaviPins kind={kind} shown={nothing} />, { surface: "map", map: kind }));
const drawnKeys: Record<MapKind, string> = { pause: "", minimap: "" };
const drawnAt: Record<MapKind, number> = { pause: -1, minimap: -1 };
let clock = 0;

function wanted(kind: MapKind): Shown {
  const page = pageOn(kind);
  if (!masterOn() || !isUp(kind) || !pinMarksOn(MARKS[kind]))
    return nothing;
  const spots = currentPins().filter((p) => p.page === page && iconDrawn(kind, page, p.row))
    .flatMap((p) => drawnSpotOf(page, p.row) ?? []);
  return { page, spots };
}

function show(kind: MapKind, shown: Shown) {
  const key = JSON.stringify(shown);
  if (key === drawnKeys[kind])
    return;
  drawnKeys[kind] = key;
  drawnAt[kind] = -1;
  roots[kind].update(<NaviPins kind={kind} shown={shown} />);
}

export function updateMapNavi({ dt }: Frame) {
  clock += dt;
  for (const kind of SCREENS) {
    const shown = wanted(kind);
    show(kind, shown);
    if (!shown.spots.length || !stepDue(clock, drawnAt[kind]))
      continue;
    drawnAt[kind] = clock;
    const side = SIDES[kind];
    shown.spots.forEach((_, k) => canvases[kind][k].redraw((d) => drawNavi(d, side / 2, side / 2, clock, LOOK[kind])));
  }
}

export function hideMapNavi() {
  for (const kind of SCREENS)
    show(kind, nothing);
}
