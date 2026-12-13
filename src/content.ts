import { item } from "longshot/content";
import { KINDS } from "./data.ts";

for (const k of Object.values(KINDS))
  for (const it of [k.item, k.doneItem])
    if (it)
      item({ id: it[0], from: "Item_AgonyStone", icon: { file: `icons/${it[1]}.png`, shadow: "icons/shadow.png" } });
