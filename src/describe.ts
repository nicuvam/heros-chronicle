import { text as progressText } from "longshot/progress";
import { areaLine } from "./areas.ts";
import { hasDone, isCollectible, row as rowOf, type Row } from "./data.ts";
import type { Stock, Version, Ware } from "./data.ts";
import { GAME, PLACE_ICONS, PRIZE_LOOKS } from "./gamedata/tables.ts";
import { chineseGame } from "./language.ts";
import { gameName } from "./names.ts";
import { lackingWords } from "./needs.ts";
import { isOn } from "./options.ts";
import { ownKindPicture, rowPicture, type Picture } from "./pictures.tsx";
import { notForSale, priceNow } from "./sale.ts";
import { blocked, type Block, canBeDone, conditionMet, flagSet, gameFlag, isDone, lineState } from "./status.ts";
import { needsLine, note, textOrEmpty } from "./texts.ts";

export type Line = Picture & { text: string; state?: boolean; dim?: boolean; warn?: boolean; under?: boolean };

const RECOVERY_HEARTS = new Set(["Obj_Heart", "Shop_Heart_Bundle"]);
const OCARINA = "Item_Ocarina_Time";
const drawn = (name: string): Picture => ({ img: `icons/panel/${name}.png` });
const ITEM_PICTURES: Record<string, Picture> = { Obj_Heart_Piece: kindPicture("heart"),
  Obj_MagicJar_Small: drawn("magic-jar") };
const GROTTO_CONTENT_PICTURES: Record<string, Picture> = {
  fairies: { pic: "Item_Bottle_Fairy" }, spirit: { pic: "Item_Bottle_Fairy" }, fountain: { pic: "Item_Bottle_Fairy" },
  stage: kindPicture("scrub"), bugs: { pic: "Item_Bottle_Bug" }, fish: { pic: "Item_Bottle_Fish" },
};

function line(text: string, more: Partial<Line> = {}): Line {
  return { text, ...more };
}

const underSeller = (ls: Line[]) => ls.map((l) => ({ ...l, under: true }));

const mark = (done: boolean | null) => (done === null ? "" : done ? "✓ " : "• ");

function doneLine(done: number, all: number): Line {
  return line(done === all ? textOrEmpty("map.allDone") : textOrEmpty("map.doneOf", { done: `${done}`, all: `${all}` }),
    { state: true });
}

function isThere(v: Version): boolean | null {
  if (!v.when)
    return true;
  const on = conditionMet(v.when);
  return on === null ? null : on !== !!v.not;
}

function shopNow(versions: Version[], page: string): Version["items"] | null {
  const here = versions.filter((v) => v.pages.includes(page));
  let unknown: Version | null = null;
  for (const v of here) {
    const there = isThere(v);
    if (there)
      return v.items;
    if (there === null)
      unknown = unknown ?? v;
  }
  return unknown ? unknown.items : here.length ? null : versions[0].items;
}

function saleWords(ware: Ware): string {
  const why = notForSale(ware), price = priceNow(ware);
  const words = why ? textOrEmpty(`map.${why}`) : price === undefined ? ""
    : textOrEmpty("map.price", { n: `${price}` });
  return words && ` — ${words}`;
}

function catalogueText(key: string) {
  return chineseGame ? progressText(key, { language: "zh-Hans" }) : progressText(key);
}

function prizeName(id: string): string {
  const item = PRIZE_LOOKS[id]?.item;
  return note(id, "n") || catalogueText(id) || (item ? itemName(item) : "");
}

function title(r: Row | undefined, fallback: string): string {
  const given = r?.kind === "gift" && r.prizes?.[0] ? prizeName(r.prizes[0]) : "";
  return (r && (note(r.id, "n") || (r.who && gameName(r.who)) || given ||
    (r.catalogue ? catalogueText(r.id) ?? "" : ""))) || textOrEmpty(fallback);
}

const shownHint = (id: string, field = "h") => (isOn("hints") ? note(id, field) : "");
const nightOnly = () => textOrEmpty("map.nightOnly");
const onlyAge = (age: number) => textOrEmpty(`map.only.${age}`);

const needsWords = (id: string) => note(id, "r") || catalogueText(`${id}.needs`) || "";

function stillNeeds(r: Row, b: Block): string {
  const words = b.needs ? lackingWords(r, b) ?? needsWords(r.id) : "";
  return words && textOrEmpty("map.stillNeeds", { item: words });
}

export function blockLine(r: Row, b: Block): string {
  return [b.age && onlyAge(b.age), b.night && nightOnly(), stillNeeds(r, b)].filter(Boolean).join(" · ");
}

function noteLines(r: Row, hint = true, holder?: Row): Line[] {
  const out: Line[] = [], block = isDone(r) ? null : blocked(r);
  const hintText = hint ? shownHint(r.id) : "", missing = block ? stillNeeds(r, block) : "";
  if (hintText)
    out.push(line(hintText));
  if (missing)
    out.push(line(missing, { warn: true }));
  else if (needsLine(r.id))
    out.push(line(needsLine(r.id)));
  if (block?.night)
    out.push(line(nightOnly(), { warn: true }));
  if (r.age && r.age !== holder?.age)
    out.push(block?.age ? line(onlyAge(r.age), { warn: true }) : line(textOrEmpty(`map.age.${r.age}`), { dim: true }));
  return out;
}

function kindPicture(kind: string): Picture {
  return ownKindPicture(kind) ?? {};
}

function itemPicture(item: string, pic?: string): Picture {
  return pic ? { pic } : ITEM_PICTURES[item] ?? (RECOVERY_HEARTS.has(item) ? { icon: "heart" }
    : item === "Epona" ? { pic: OCARINA } : {});
}

function itemName(item: string): string {
  return gameName(item) || textOrEmpty(`map.items.${item}`) || textOrEmpty("map.unknown");
}

function itemLine(item: string, pic: string | undefined, prefix: string): Line {
  return line(`${prefix}${itemName(item)}`, itemPicture(item, pic));
}

function placeLines(r: Row, page: string): Line[] {
  const found = r.found ? flagSet(r.found) : null;
  const status = found === null ? "" : textOrEmpty(found ? "map.found" : "map.notFound");
  const icon = r.icon === undefined ? undefined : PLACE_ICONS[`${r.icon}`];
  const named = title(r, r.icon === undefined ? "map.place" : `map.places.${r.icon}`) || textOrEmpty("map.place");
  const lines = [line(named, icon ? { map: icon } : {}), ...noteLines(r), ...prizeLines(r)];
  const stock = r.shop ? shopNow(r.shop, page) : [];
  const stockMark = (name: string) => {
    const prize = (r.prizes ?? []).find((id) => PRIZE_LOOKS[id]?.item === name);
    return prize ? mark(lineState(prize) ?? false) : "";
  };
  return [...lines,
    ...(stock === null ? [line(textOrEmpty("map.shopClosed"))] : underSeller(stock.map((it) =>
      line(`${stockMark(it.name)}${itemName(it.item)}${saleWords(it)}`, itemPicture(it.name, it.pic))))),
    ...progressLines(r),
    ...(status ? [line(status, { state: true })] : [])];
}

function prizeLines(r: Row): Line[] {
  const out: Line[] = [];
  for (const id of (r.prizes ?? []).filter((prize) => !PRIZE_LOOKS[prize]?.stock)) {
    const m = mark(lineState(id)), x = rowOf(id);
    if (x?.kind === "chest") {
      out.push(...dropLines(x, m), ...noteLines(x, true, r));
    } else if (x) {
      out.push(line(`${m}${title(x, kindKey(x.kind))}`, rowPicture(x)), ...noteLines(x, true, r));
    } else {
      const look = PRIZE_LOOKS[id] ?? {}, prefix = look.mask ? `${m}${textOrEmpty(`map.masks.${look.mask}`)}: ` : m;
      out.push(line(`${prefix}${prizeName(id) || textOrEmpty("map.unknown")}`,
        look.pic ? { pic: look.pic } : look.item ? itemPicture(look.item) : {}), ...prizeNotes(id));
    }
  }
  return out;
}

function prizeNotes(id: string): Line[] {
  return [shownHint(id), needsLine(id)].filter(Boolean).map((text) => line(text));
}

function progressLines(r: Row): Line[] {
  const states = (r.prizes ?? []).map(lineState);
  return states.length ? [doneLine(states.filter(Boolean).length, states.length)] : [];
}

function grotto(g: Row, page: string): Line[] {
  const lines = [line(textOrEmpty(g.grave ? "map.grave" : "map.grotto"), kindPicture("grotto")), ...prizeLines(g)];
  for (const s of g.scrubs ?? []) {
    const x = !s.pages || s.pages.includes(page) ? rowOf(s.row) : undefined;
    if (x)
      lines.push(line(title(x, "map.thing.scrub"), kindPicture("scrub")), ...underSeller(stockLines(x)));
  }
  for (const [kind, n] of Object.entries(g.counts ?? {})) {
    const rupee = kind.startsWith(GAME.rupee);
    const name = rupee ? itemName(kind) : textOrEmpty(`map.kinds.${kind}`);
    lines.push(line(`${name}${n > 1 ? ` ×${n}` : ""}`,
      rupee ? { pic: kind } : GROTTO_CONTENT_PICTURES[kind] ?? kindPicture(kind)));
    const hint = shownHint(g.id, `in.${kind}.h`);
    if (hint)
      lines.push(line(hint));
  }
  if (lines.length === 1)
    lines.push(line(textOrEmpty("map.nothingInside")));
  return [...lines, ...progressLines(g)];
}

function stockLines(r: Row): Line[] {
  const bottled = !!r.bottle && r.bottle.flags.some(gameFlag);
  const stock: Stock[] = (bottled ? r.bottle?.stock : r.stock) ?? [];
  const once = canBeDone(r) && stock.length === 1 ? mark(isDone(r)) : "";
  return stock.flatMap((s) => {
    const or = s.or && (s.or.all ? s.or.flags.every(gameFlag) : s.or.flags.some(gameFlag)) ? s.or : null;
    const shown = or ?? s;
    return [itemLine(shown.item, shown.pic, once),
      ...(s.fewest ? [line(textOrEmpty("map.orFewest"), { dim: true })] : [])];
  });
}

function scrub(r: Row): Line[] {
  const talked = r.talk ? [line(textOrEmpty(gameFlag(r.talk) ? "map.found" : "map.notFound"), { state: true })] : [];
  return [line(title(r, "map.thing.scrub"), kindPicture("scrub")), ...noteLines(r, false), ...whereLines(r),
    ...underSeller(stockLines(r)), ...talked];
}

function thing(r: Row): Line[] {
  if (r.kind === "scrub")
    return scrub(r);
  const lines = [line(title(r, `map.thing.${r.kind}`), rowPicture(r)), ...prizeLines(r)];
  lines.push(...noteLines(r, r.kind !== "gift"), ...whereLines(r));
  if (hasDone(r.kind) && r.kind !== "silver")
    lines.push(line(textOrEmpty(`map.thingState.${r.kind}.${isDone(r) ? 1 : 0}`), { state: true }));
  else if (r.usable)
    lines.push(line(textOrEmpty(`map.thingState.${r.kind}.${gameFlag(r.usable) ? 1 : 0}`), { state: true }));
  else if (canBeDone(r))
    lines.push(line(textOrEmpty(isDone(r) ? "map.found" : "map.notCollected"), { state: true }));
  return lines;
}

function dropLines(r: Row, prefix: string): Line[] {
  const instead = r.instead ? [line(textOrEmpty("map.instead", { has: itemName(r.instead.has),
    item: itemName(r.instead.item) }), { dim: true })] : [];
  return [r.drop ? itemLine(r.drop, r.pic, prefix) : r.fewest ? line(`${prefix}${textOrEmpty("map.chestFewest")}`)
    : line(textOrEmpty("map.contains", { item: textOrEmpty("map.unknown") })), ...instead];
}

function chest(r: Row): Line[] {
  return [line(title(r, "map.chest"), kindPicture("chest")), ...dropLines(r, ""), ...noteLines(r), ...whereLines(r),
    line(textOrEmpty(isDone(r) ? "map.opened" : "map.closed"), { state: true })];
}

function whereLines(r: Row): Line[] {
  return r.where ? [line(textOrEmpty(`map.where.${r.where}`))] : [];
}

function areaLines(page: string, kind: string): Line[] {
  const total = areaLine(page, kind);
  return total ? [line(total)] : [];
}

function kindKey(kind: string): string {
  return kind === "chest" || isCollectible(kind) ? `map.${kind}` : `map.thing.${kind}`;
}

function group(g: Row, page: string): Line[] {
  const members = (g.members ?? []).map((m) => rowOf(m)).filter((m): m is Row => !!m);
  const lines = [line(`${textOrEmpty(kindKey(g.kind))} ×${members.length}`, kindPicture(g.kind))];
  if (!hasDone(g.kind) && !isCollectible(g.kind))
    return [...lines, ...noteLines(members[0])];
  let done = 0;
  for (const m of members) {
    const st = isDone(m);
    done += st ? 1 : 0;
    lines.push(line(`${mark(st)}${title(m, kindKey(g.kind))}`), ...noteLines(m));
  }
  lines.push(doneLine(done, members.length));
  return [...lines, ...areaLines(page, g.kind)];
}

export function describe(id: string, page: string): Line[] {
  const r = id ? rowOf(id) : undefined;
  if (!r)
    return [line("?")];
  if (r.members)
    return group(r, page);
  if (r.kind === "place")
    return placeLines(r, page);
  if (isCollectible(r.kind))
    return [line(title(r, kindKey(r.kind)), kindPicture(r.kind)), ...noteLines(r),
      line(textOrEmpty(isDone(r) ? "map.found" : "map.notCollected"), { state: true }), ...areaLines(page, r.kind)];
  if (r.kind === "grotto")
    return grotto(r, page);
  if (r.kind === "chest")
    return chest(r);
  return thing(r);
}
