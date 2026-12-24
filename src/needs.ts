import type { Row, Test } from "./data.ts";
import { gameName } from "./names.ts";
import { itemGot, wordsKey } from "./need-keys.ts";
import { type Block, lacking } from "./status.ts";
import { textOrEmpty } from "./texts.ts";

const SWORD = "Weapon_Sword_Master";
const LARGER_BAGS = ["Item_BombBag_Medium", "Item_BombBag_Large"];

const isSword = (t: Test) => itemGot(t) === SWORD;

function waysOf(t: Test): string[] {
  if ("any" in t)
    return [...new Set(t.any.filter((way) => !isSword(way)).flatMap(waysOf))];
  const item = itemGot(t), n = "min" in t ? `${t.n}` : "";
  const words = textOrEmpty(`map.lacks.${wordsKey(t)}`, { n }) || (item && gameName(item));
  return words && !(item && LARGER_BAGS.includes(item)) ? [words] : [];
}

const either = (ways: string[]) => ways.reduce((one, other) => textOrEmpty("map.either", { one, other }));

export function lackingWords(r: Row, block: Block): string | null {
  const lacks = lacking(r), untold = block.age ? lacks.filter((t) => !isSword(t)) : lacks;
  if (lacks.length && !untold.length)
    return "";
  const needs = untold.map(waysOf).filter((ways) => ways.length);
  const alone = new Set(needs.filter((ways) => ways.length === 1).flat());
  const said = needs.filter((ways) => ways.length === 1 || !ways.some((way) => alone.has(way))).map(either);
  return [...new Set(said)].join(", ") || null;
}
