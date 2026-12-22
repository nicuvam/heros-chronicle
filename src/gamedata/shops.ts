import { read } from "longshot/content";
import type { Ware } from "./model.ts";
import { GAME } from "./tables.ts";

type Goods = {
  Actor?: unknown;
  StockNum?: number;
  PriceOffset?: number;
  ConditionalPriceOffsetList?: { GameDataFlag: string; PriceOffset: number }[];
  Release?: { IsCheckReleaseGameData?: boolean; ReleaseGameData?: string; IsCheckSoldOutGameData?: boolean;
    SoldOutGameData?: string };
};
export type Sale = Omit<Ware, "name" | "pic">;

const COMPONENT = "Shop", UNLIMITED = -1;
const ACTOR_OF_PATH = /([^/.]+)\.[^/]*$/;

const itemOf = (goods: Goods) => (typeof goods.Actor === "string" ? ACTOR_OF_PATH.exec(goods.Actor)?.[1] : undefined);

async function basePrice(item: string): Promise<number> {
  const row = await read.row(GAME.prices, item) as { BuyingPrice?: number } | null;
  return row?.BuyingPrice ?? 0;
}

function saleOf(keeper: string, goods: Goods, index: number, item: string, base: number): Sale {
  const { Release: waits = {}, StockNum: most = UNLIMITED } = goods;
  const price = base + (goods.PriceOffset ?? 0);
  const discounts = (goods.ConditionalPriceOffsetList ?? []).map((d): [string, number] =>
    [d.GameDataFlag, base + d.PriceOffset]);
  return { item, ...(price > 0 ? { price } : {}), ...(discounts.length ? { discounts } : {}),
    ...(waits.IsCheckReleaseGameData ? { comingUntil: waits.ReleaseGameData } : {}),
    ...(waits.IsCheckSoldOutGameData ? { soldOutUntil: waits.SoldOutGameData } : {}),
    ...(most > UNLIMITED ? { stock: { sold: `${GAME.soldNum}${keeper}.${index}`, most } } : {}) };
}

export async function salesOf(keeper: string): Promise<Sale[]> {
  const shop = await read.component(keeper, COMPONENT) as { GoodsList?: Goods[] } | null;
  const sales: Sale[] = [];
  for (const [i, goods] of (shop?.GoodsList ?? []).entries()) {
    const item = itemOf(goods);
    if (item)
      sales.push(saleOf(keeper, goods, i, item, await basePrice(item)));
  }
  return sales;
}
