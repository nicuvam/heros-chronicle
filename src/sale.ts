import type { Ware } from "./data.ts";
import { GAME } from "./gamedata/tables.ts";
import { conditionMet, flagValue } from "./status.ts";

type NotForSale = "comingSoon" | "onLoan" | "soldOut";

const waits = (condition: string | undefined) => condition !== undefined && conditionMet(condition) === false;
const held = (item: string) => (flagValue(GAME.held.join(item)) ?? 0) > 0;
const soldAll = ({ stock }: Ware) => stock !== undefined && (flagValue(stock.sold) ?? 0) >= stock.most;

export function notForSale(ware: Ware): NotForSale | null {
  if (waits(ware.soldOutUntil) || soldAll(ware))
    return "soldOut";
  if (!waits(ware.comingUntil))
    return null;
  return ware.price === undefined && held(ware.name) ? "onLoan" : "comingSoon";
}

export function priceNow(ware: Ware): number | undefined {
  return ware.discounts?.find(([condition]) => conditionMet(condition))?.[1] ?? ware.price;
}
