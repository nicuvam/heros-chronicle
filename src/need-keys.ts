import type { Test } from "./gamedata/model.ts";

const GOT = "IsGet.", PLANTED = "IsPlantedMagicBean_SmallFarm";

export const itemGot = (t: Test): string | undefined =>
  "bool" in t && t.bool.startsWith(GOT) ? t.bool.slice(GOT.length) : undefined;

export function wordsKey(t: Test): string {
  if ("bool" in t)
    return t.bool.startsWith(PLANTED) ? PLANTED : t.bool;
  if ("step" in t)
    return `${t.step}.${t.of[0]}`;
  return "min" in t ? t.min : "";
}
