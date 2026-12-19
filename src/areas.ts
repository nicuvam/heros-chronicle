import { isCollectible, type Collectible } from "./data.ts";
import { isOn } from "./options.ts";
import { isDone } from "./status.ts";
import { areaNameOf } from "./names.ts";
import { textOrEmpty } from "./texts.ts";
import { collectedOn } from "./things.ts";

type Total = { found: number; total: number };

function areaTotal(page: string, kind: Collectible): Total | null {
  let found = 0, total = 0;
  for (const { row } of collectedOn(page))
    if (row.kind === kind) {
      total++;
      found += isDone(row) ? 1 : 0;
    }
  return total ? { found, total } : null;
}

export function areaLine(page: string, kind: string): string {
  const area = areaNameOf(page);
  const n = area && isCollectible(kind) && isOn("totals") ? areaTotal(page, kind) : null;
  return n ? textOrEmpty(`map.areaTotal.${kind}`, { area, found: `${n.found}`, total: `${n.total}` }) : "";
}
