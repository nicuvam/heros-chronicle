import { areaLine } from "./areas.ts";
import { entryRecord, hasDone, isCollectible, parsePlaceEntry, picture, record, RECORDS, type PlaceEntry, type Rec,
  type Version } from "./data.ts";
import { isOn } from "./options.ts";
import type { Picture } from "./pictures.tsx";
import { blocked, type Block } from "./rules.ts";
import { counted, flagSet, gameFlag, isDone, prizeDone, ruleValue } from "./status.ts";
import { gameText, needsLine, note, textOrEmpty } from "./texts.ts";

export type Line = Picture & { text: string; state?: boolean; dim?: boolean; warn?: boolean; under?: boolean };

const RECOVERY_HEARTS = new Set(["Obj_Heart", "Shop_Heart_Bundle"]);
const OCARINA = "Item_Ocarina_Time";
const drawn = (name: string): Picture => ({ img: `icons/panel/${name}.png` });
const KIND_PICTURES: Record<string, Picture> = { heart: drawn("heart-piece"), container: drawn("heart-container"),
  chest: drawn("chest"), thought: drawn("fairy-thought"), song: { pic: OCARINA } };
const PLACE_PICTURES: Record<string, Picture> = { shop: drawn("shop"), minigame: drawn("minigame"),
  fairy: drawn("great-fairy"), other: drawn("house") };
const ITEM_PICTURES: Record<string, Picture> = { Obj_Heart_Piece: drawn("heart-piece"),
  Obj_MagicJar_Small: drawn("magic-jar") };

function line(text: string, more: Partial<Line> = {}): Line {
  return { text, ...more };
}

const underSeller = (ls: Line[]) => ls.map((l) => ({ ...l, under: true }));

const mark = (done: boolean | null) => (done === null ? "" : done ? "✓ " : "• ");

function doneLine(done: number, all: number): Line {
  return line(done === all ? gameText("map.allDone") : textOrEmpty("map.doneOf", { done: `${done}`, all: `${all}` }),
    { state: true });
}

function isThere(v: Version): boolean | null {
  if (!v.when)
    return true;
  const on = v.exp ? ruleValue(v.when) : flagSet(v.when);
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

const shopByPlaceFlag = new Map(RECORDS.flatMap((r) => (r.shop && r.flag ? [[r.flag, r.shop] as const] : [])));

function title(r: Rec | undefined, fallback: string): string {
  return (r && (note(r.id, "n") || (r.who ? gameText(`map.who.${r.id}`) : "") ||
    (r.prizes?.[0]?.note ? note(r.prizes[0].note, "n") : ""))) || gameText(fallback);
}

const shownHint = (id: string, field = "h") => (isOn("hints") ? note(id, field) : "");
const stillNeeds = (needs: string) => textOrEmpty("map.stillNeeds", { item: needs });
const nightOnly = () => gameText("map.nightOnly");
const onlyAge = (age: number) => gameText(`map.only.${age}`);

export function blockLine(b: Block): string {
  return [b.age && onlyAge(b.age), b.night && nightOnly(), b.needs && stillNeeds(b.needs)].filter(Boolean)
    .join(" · ");
}

function noteLines(r: Rec, hint = true, holder?: Rec): Line[] {
  const out: Line[] = [], block = isDone(r) ? null : blocked(r);
  const hintText = hint ? shownHint(r.id) : "";
  if (hintText)
    out.push(line(hintText));
  const needs = needsLine(r.id);
  if (block?.needs)
    out.push(line(stillNeeds(block.needs), { warn: true }));
  else if (needs)
    out.push(line(needs));
  if (block?.night)
    out.push(line(nightOnly(), { warn: true }));
  if (r.age && r.age !== holder?.age)
    out.push(block?.age ? line(onlyAge(r.age), { warn: true }) : line(gameText(`map.age.${r.age}`), { dim: true }));
  return out;
}

function kindPicture(kind: string): Picture {
  const pic = picture(kind);
  return pic ? { pic } : KIND_PICTURES[kind] ?? {};
}

function itemPicture(item: string, pic?: string): Picture {
  return pic ? { pic } : ITEM_PICTURES[item] ?? (RECOVERY_HEARTS.has(item) ? { icon: "heart" }
    : item === "Epona" ? { pic: OCARINA } : {});
}

function itemLine(item: string, shown: { pic?: string } | undefined, prefix: string, sold = false): Line {
  return line(`${prefix}${(sold && gameText(`map.stock.${item}`)) || gameText(`map.items.${item}`) || item}`,
    itemPicture(item, shown?.pic));
}

function placeLines({ type, foundFlag }: PlaceEntry, entry: string, page: string): Line[] {
  const found = foundFlag ? flagSet(foundFlag) : null;
  const status = found === null ? "" : gameText(found ? "map.found" : "map.notFound");
  const r = entryRecord(entry);
  const lines = [line(title(r, `map.places.${type}`) || gameText("map.place"), r?.cat ? PLACE_PICTURES[r.cat] : {})];
  if (r)
    lines.push(...noteLines(r), ...prizeLines(r));
  const versions = foundFlag ? shopByPlaceFlag.get(foundFlag) : undefined;
  const stock = versions ? shopNow(versions, page) : [];
  const prize = (name: string) => r?.prizes?.find((p) => p.stock && p.item === name);
  const stockMark = (name: string) => {
    const p = prize(name);
    return p ? mark(prizeDone(p) ?? false) : "";
  };
  const soldOut = (sold?: boolean) => (sold ? ` — ${gameText("map.soldOut")}` : "");
  return [...lines,
    ...(stock === null ? [line(gameText("map.shopClosed"))] : underSeller(stock.map((it) =>
      line(`${stockMark(it.name)}${gameText(`map.stock.${it.name}`) || it.item}${soldOut(it.sold)}`,
        itemPicture(it.name, it.pic))))),
    ...(r ? progressLines(r) : []),
    ...(status ? [line(status, { state: true })] : [])];
}

function prizeLines(r: Rec): Line[] {
  const out: Line[] = [];
  const bottled = !!r.bottle && r.bottle.flags.some(gameFlag);
  for (const p of (bottled ? r.bottle?.prizes : r.prizes) ?? []) {
    if (p.stock)
      continue;
    const m = mark(prizeDone(p));
    const x = p.rec ? record(p.rec) : undefined;
    if (x?.kind === "chest") {
      out.push(...dropLines(x, m), ...noteLines(x, true, r));
    } else if (x) {
      out.push(line(`${m}${title(x, kindKey(x.kind))}`, kindPicture(x.kind)), ...noteLines(x, true, r));
    } else if (p.note) {
      out.push(line(`${m}${note(p.note, "n")}`, p.pic ? { pic: p.pic } : {}), ...prizeNotes(p.note));
    } else {
      const or = p.or && (p.or.all ? p.or.flags.every(gameFlag) : p.or.flags.some(gameFlag)) ? p.or : null;
      out.push(itemLine(or ? or.item : p.item ?? "", or ?? p, p.mask ? `${m}${gameText(`map.masks.${p.mask}`)}: ` : m,
        r.kind === "scrub"));
      if (p.fewest)
        out.push(line(gameText("map.orFewest"), { dim: true }));
    }
  }
  return out;
}

function prizeNotes(id: string): Line[] {
  return [shownHint(id), needsLine(id)].filter(Boolean).map((text) => line(text));
}

function progressLines(r: Rec): Line[] {
  const states = (r.prizes ?? []).filter(counted).map(prizeDone);
  return states.length ? [doneLine(states.filter(Boolean).length, states.length)] : [];
}

const GROTTO_CONTENT_PICTURES: Record<string, Picture> = {
  fairies: { pic: "Item_Bottle_Fairy" }, spirit: { pic: "Item_Bottle_Fairy" }, fountain: { pic: "Item_Bottle_Fairy" },
  stage: kindPicture("scrub"), bugs: { pic: "Item_Bottle_Bug" }, fish: { pic: "Item_Bottle_Fish" },
};

function grotto(g: Rec, page: string): Line[] {
  const lines = [line(gameText(g.grave ? "map.grave" : "map.grotto"), kindPicture("grotto")), ...prizeLines(g)];
  for (const s of g.scrubs ?? []) {
    const x = !s.pages || s.pages.includes(page) ? record(s.rec) : undefined;
    if (x)
      lines.push(line(title(x, "map.thing.scrub"), kindPicture("scrub")), ...underSeller(prizeLines(x)));
  }
  for (const [kind, n] of Object.entries(g.counts ?? {})) {
    const rupee = kind.startsWith("Obj_Rupee_");
    const name = gameText(rupee ? `map.items.${kind}` : `map.kinds.${kind}`);
    lines.push(line(`${name}${n > 1 ? ` ×${n}` : ""}`,
      rupee ? { pic: kind } : GROTTO_CONTENT_PICTURES[kind] ?? kindPicture(kind)));
    const hint = shownHint(g.id, `in.${kind}.h`);
    if (hint)
      lines.push(line(hint));
  }
  if (lines.length === 1)
    lines.push(line(gameText("map.nothingInside")));
  return [...lines, ...progressLines(g)];
}

function scrub(r: Rec): Line[] {
  const talked = r.talk ? [line(gameText(gameFlag(r.talk) ? "map.found" : "map.notFound"), { state: true })] : [];
  return [line(title(r, "map.thing.scrub"), kindPicture("scrub")), ...noteLines(r, false), ...whereLines(r),
    ...underSeller(prizeLines(r)), ...progressLines(r), ...talked];
}

function thing(r: Rec): Line[] {
  if (r.kind === "scrub")
    return scrub(r);
  const lines = [line(title(r, `map.thing.${r.kind}`), r.song !== undefined ? { pic: OCARINA } : kindPicture(r.kind)),
    ...prizeLines(r)];
  lines.push(...noteLines(r, r.kind !== "gift"), ...whereLines(r));
  if (hasDone(r.kind) && r.kind !== "silver")
    lines.push(line(gameText(`map.thingState.${r.kind}.${isDone(r) ? 1 : 0}`), { state: true }));
  else if (r.usable)
    lines.push(line(gameText(`map.thingState.${r.kind}.${gameFlag(r.usable) ? 1 : 0}`), { state: true }));
  else if (r.placement)
    lines.push(line(gameText(isDone(r) ? "map.found" : "map.notCollected"), { state: true }));
  return lines;
}

function dropLines(r: Rec, prefix: string): Line[] {
  const name = (item: string) => gameText(`map.items.${item}`) || gameText(`map.stock.${item}`) || item;
  const instead = r.instead
    ? [line(textOrEmpty("map.instead", { has: name(r.instead.has), item: name(r.instead.item) }), { dim: true })] : [];
  return [r.drop ? itemLine(r.drop, r, prefix) : r.fewest ? line(`${prefix}${gameText("map.chestFewest")}`)
    : line(textOrEmpty("map.contains", { item: gameText("map.unknown") })), ...instead];
}

function chest(r: Rec): Line[] {
  return [line(title(r, "map.chest"), kindPicture("chest")), ...dropLines(r, ""),
    ...noteLines(r),
    ...whereLines(r),
    line(gameText(isDone(r) ? "map.opened" : "map.closed"), { state: true })];
}

function whereLines(r: Rec): Line[] {
  return r.where ? [line(gameText(`map.where.${r.where}`))] : [];
}

function areaLines(page: string, kind: string): Line[] {
  const total = areaLine(page, kind);
  return total ? [line(total)] : [];
}

function kindKey(kind: string): string {
  return kind === "chest" || isCollectible(kind) ? `map.${kind}` : `map.thing.${kind}`;
}

function group(g: Rec, page: string): Line[] {
  const members = (g.members ?? []).map((m) => record(m)).filter((m): m is Rec => !!m);
  const lines = [line(`${gameText(kindKey(g.kind))} ×${members.length}`, kindPicture(g.kind))];
  if (!hasDone(g.kind) && !isCollectible(g.kind)) {
    const sold = new Set<string>();
    for (const m of members)
      for (const p of m.prizes ?? [])
        if (!sold.has(p.item ?? "")) {
          sold.add(p.item ?? "");
          lines.push(...underSeller([itemLine(p.item ?? "", p, mark(prizeDone(p)))]));
        }
    return [...lines, ...noteLines(members[0], g.kind !== "scrub")];
  }
  let done = 0;
  for (const m of members) {
    const st = isDone(m);
    done += st ? 1 : 0;
    lines.push(g.kind === "chest" ? itemLine(m.drop ?? "", m, mark(st))
      : line(`${mark(st)}${title(m, kindKey(g.kind))}`));
    lines.push(...noteLines(m));
  }
  lines.push(doneLine(done, members.length));
  return [...lines, ...areaLines(page, g.kind)];
}

export function describe(entry: string, page: string): Line[] {
  if (!entry)
    return [line("?")];
  const place = parsePlaceEntry(entry);
  if (place)
    return placeLines(place, entry, page);
  const r = record(entry);
  if (!r)
    return [line("?")];
  if (r.members)
    return group(r, page);
  if (isCollectible(r.kind))
    return [line(title(r, kindKey(r.kind)), kindPicture(r.kind)), ...noteLines(r),
      line(gameText(isDone(r) ? "map.found" : "map.notCollected"), { state: true }), ...areaLines(page, r.kind)];
  if (r.kind === "grotto")
    return grotto(r, page);
  if (r.kind === "chest")
    return chest(r);
  return thing(r);
}
