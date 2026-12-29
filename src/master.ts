import { action } from "longshot/input";
import { changed, get, set } from "longshot/settings";
import { mapText } from "./language.ts";
import { debug } from "./log.ts";
import { notice } from "./notice.tsx";
import { signal } from "./signal.ts";

const MAP_PICTURE = "Item_Dungeon_Map";
const switched = signal();
let on = get("show") !== false;

export function masterOn(): boolean {
  return on;
}

export function onMaster(listener: () => void) {
  switched.on(listener);
}

function announce(key: string) {
  const call = mapText(`${key}.t`), line = mapText(`${key}.l`);
  debug(`${call} ${line}`);
  notice(call, line, { pic: MAP_PICTURE });
}

function switchIcons(now: boolean) {
  on = now;
  switched.emit();
  announce(now ? "icons.on" : "icons.off");
}

changed.on("show", () => {
  const now = get("show") !== false;
  if (now !== on)
    switchIcons(now);
});

action("toggle_show").pressed.on(() => {
  switchIcons(!on);
  set("show", on);
});
