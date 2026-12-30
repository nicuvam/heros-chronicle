import type { GameMode } from "longshot";
import { mapLoaded } from "longshot/game";
import { now } from "longshot/time";
import { MS_A_SECOND } from "./limits.ts";
import { onPageChange, pageOn } from "./map-screens.ts";

const AREA_NAME_S = 4.5;
let page = "", ends = 0;

function awaitName() {
  ends = now() + AREA_NAME_S * MS_A_SECOND;
}

export function areaNameShows(mode: GameMode): boolean {
  if (now() >= ends)
    return false;
  if (mode === "movie")
    awaitName();
  return true;
}

mapLoaded.on(awaitName);
onPageChange((on) => {
  const next = pageOn(on);
  if (on !== "minimap" || !next || next === page)
    return;
  page = next;
  awaitName();
});
