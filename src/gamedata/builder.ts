import { read } from "longshot/content";
import { textSync } from "longshot/files";
import { cached } from "../cached.ts";
import { debug, warn, whenRefused } from "../log.ts";
import { Labels } from "./labels.ts";
import { layOut } from "./layout.ts";
import { type OwnLine, ownLines, parseNeeds, parseTest, prizesOf, references, withReferences } from "./lines.ts";
import { type Entry, floorHeights, isDungeon, minFloor } from "./mapparam.ts";
import { type Built, type CatalogueRow, type FromBuilder, ROW_KINDS, type Stage, type ToBuilder } from "./messages.ts";
import type { Line, Model, Page, Row, Stock, Version } from "./model.ts";
import { indexOf, Landings, type Made, PageAreas, pageLevel, PageMaker } from "./pages.ts";
import { type Placed, Placements } from "./placements.ts";
import { BOSSES, COMPASS_OF, EXTRAS, GAME, GROUPS, RULES, type RowExtras } from "./tables.ts";

type Ask = (question: FromBuilder) => Promise<ToBuilder>;
type Progress = (stage: Stage, share: number) => void;
type Pages = { pages: Map<string, Entry>; scales: Map<string, number>; dungeons: Map<string, string> };

const LINES = "data/lines.tsv", MASTER_QUEST = "_MQ", NO_PLACEMENT = "0000000000000000";
const PLACING = new Set(["at", "key", "poe"]);
const SHOWN: readonly (keyof RowExtras & keyof Row)[] = ["age", "night", "cat", "found", "where", "grave", "talk",
  "usable", "song"];
const PAGES_A_TURN = 8, ROWS_A_MESSAGE = 40, LINES_A_MESSAGE = 30, PAGES_A_MESSAGE = 4, PROGRESS_STEPS = 25;
const WARE = new RegExp(GAME.ware);

class Problems {
  complete = true;

  refused(what: string): (e: unknown) => void {
    return whenRefused((e) => {
      warn(`${what} can't be read`, e);
      this.complete = false;
    });
  }
}

function reporter(stage: Stage, progress: Progress): (share: number) => void {
  let shown = -1;
  return (share) => {
    const step = Math.floor(share * PROGRESS_STEPS);
    if (step !== shown) {
      shown = step;
      progress(stage, share);
    }
  };
}

async function answer(ask: Ask, question: FromBuilder): Promise<Exclude<ToBuilder, { build: unknown }>> {
  const reply = await ask(question);
  if ("build" in reply)
    throw new Error("the map data builder was asked to build again while building");
  return reply;
}

const pause = (ask: Ask) => answer(ask, { pause: true });

function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 1;
}

async function readPages(problems: Problems, progress: Progress): Promise<Pages> {
  const listed = (await read.mapPages()).filter((p) => !p.page.endsWith(MASTER_QUEST));
  const pages = new Map<string, Entry>(), scales = new Map<string, number>(), dungeons = new Map<string, string>();
  const report = reporter("pages", progress);
  for (const [i, p] of listed.entries()) {
    const param = await read.mapParam(p.page).catch((e: unknown) => {
      problems.refused(`the map page ${p.page}`)(e);
      return null;
    });
    if (param) {
      pages.set(p.page, param);
      if (p.capture && p.capture.height > 0)
        scales.set(p.page, RULES.pausePx / p.capture.height);
      if (param.dungeon?.name && isDungeon(param))
        dungeons.set(p.page, param.dungeon.name);
    }
    report((i + 1) / listed.length);
  }
  const dungeonScale = middle([...scales].flatMap(([key, scale]) => (isDungeon(pages.get(key) ?? {}) ? [scale] : [])));
  for (const key of pages.keys())
    if (!scales.has(key))
      scales.set(key, dungeonScale);
  return { pages, scales, dungeons };
}

function wantedReads(reads: Placements, own: readonly OwnLine[], catalogue: readonly CatalogueRow[],
  pages: ReadonlyMap<string, Entry>) {
  const want = (text: string | undefined) => references(text ?? "").forEach((r) => reads.wantActor(r.map, r.actor));
  for (const line of own)
    want(line.test);
  for (const extras of Object.values(EXTRAS)) {
    Object.values(extras.inside ?? {}).flat().forEach(want);
    want(extras.bottle?.ref);
    for (const v of extras.shop ?? []) {
      (v.soldOut ?? []).forEach(want);
      references(v.keeper ?? "").forEach((r) => reads.wantLinks(r.map, r.actor));
    }
  }
  Object.values(RULES.squares).forEach((s) => want(s.at));
  for (const row of catalogue)
    row.placements.forEach((id) => reads.wantId(id));
  for (const page of pages.keys())
    reads.wantMap(page);
}

class Resolver {
  readonly lines: Record<string, Line> = {};
  readonly placed = new Map<string, Placed[]>();
  readonly lost = new Set<string>();

  constructor(readonly reads: Placements) {}

  line(own: OwnLine) {
    const places: Placed[] = [];
    const test = withReferences(own.test, (ref, word) => {
      const p = this.reads.resolve(ref);
      if (!p) {
        this.lost.add(own.id);
        return NO_PLACEMENT;
      }
      if (PLACING.has(word))
        places.push(p);
      return word === "poe" ? `${p.params[GAME.fenceId] ?? NO_PLACEMENT}` : p.id;
    });
    this.lines[own.id] = { ...(own.test ? { test: parseTest(test) } : {}),
      ...(own.needs ? { needs: parseNeeds(own.needs) } : {}) };
    this.placed.set(own.id, places);
  }
}

function shownExtras(row: Row, extras: RowExtras) {
  for (const key of SHOWN)
    if (extras[key] !== undefined)
      Object.assign(row, { [key]: extras[key] });
}

function made(row: Row, index: number, places: Placed[], reads: Placements): Made {
  const extras = EXTRAS[row.id] ?? {};
  shownExtras(row, extras);
  const inside = Object.fromEntries(Object.entries(extras.inside ?? {}).map(([kind, refs]) =>
    [kind, refs.flatMap((t) => references(t).flatMap((r) => reads.resolve(r) ?? []))]));
  return { row, index, extras, places, inside };
}

function catalogueRow(c: CatalogueRow, reads: Placements): [Row, Placed[]] {
  const places = c.placements.flatMap((id) => reads.everywhere(id));
  const kind = ROW_KINDS[c.kind] === "heart" && places[0]?.actor === GAME.heartContainer ? "container"
    : ROW_KINDS[c.kind];
  return [{ id: c.id, kind, catalogue: true, placements: c.placements }, places];
}

function rowsOf(catalogue: readonly CatalogueRow[], own: readonly OwnLine[], resolver: Resolver): Made[] {
  const reads = resolver.reads, out: Made[] = [];
  for (const c of catalogue) {
    const [row, places] = catalogueRow(c, reads);
    out.push(made(row, out.length, places, reads));
  }
  for (const line of own) {
    if (line.kind === "prize")
      continue;
    const prizes = prizesOf(resolver.lines[line.id].test), places = resolver.placed.get(line.id) ?? [];
    const row: Row = { id: line.id, kind: line.kind, ...(prizes.length ? { prizes } : {}),
      ...(places.length ? { placements: places.map((p) => p.id) } : {}) };
    out.push(made(row, out.length, places, reads));
  }
  const kindOf = new Map(out.map((m) => [m.row.id, m.row.kind]));
  for (const [group, members] of Object.entries(GROUPS)) {
    const kind = kindOf.get(members[0]);
    if (kind && members.every((m) => kindOf.has(m)))
      out.push(made({ id: group, kind, members: [...members] }, out.length, [], reads));
  }
  return out;
}

const text = (p: Placed, key: string) => (typeof p.params[key] === "string" ? p.params[key] as string : "");

function chestFacts(m: Made) {
  const drop = m.places.map((p) => text(p, GAME.drop)).filter(Boolean).at(-1);
  if (drop)
    m.row.drop = drop;
  else if (m.places.length)
    m.row.fewest = 1;
  const instead = m.places.filter((p) => text(p, GAME.checkActor) && text(p, GAME.substitute)).at(-1);
  if (instead)
    m.row.instead = { has: text(instead, GAME.checkActor), item: text(instead, GAME.substitute) };
}

function stockOf(p: Placed | undefined, extras: RowExtras): Stock[] {
  if (!p)
    return [];
  const items = GAME.stockItems.map((k) => text(p, k)).filter(Boolean);
  return items.length ? items.map((item) => ({ item })) : (extras.sells ?? []).map((s) => ({ ...s }));
}

const decimal = (id: string) => BigInt(`0x${id}`).toString();
const openedFlag = (placement: string) => `${GAME.opened}${decimal(placement)}`;

function heldFlags(key: string, dungeons: ReadonlyMap<string, string>): Pick<Page, "compass" | "dungeonMap"> {
  const dungeon = dungeons.get(key) ?? Object.entries(COMPASS_OF).find(([part]) => key.startsWith(part))?.[1];
  return dungeon === undefined ? {}
    : { compass: GAME.compass.join(dungeon), dungeonMap: GAME.dungeonMap.join(dungeon) };
}

async function existing(ask: Ask, names: readonly string[]): Promise<(name: string) => boolean> {
  const reply = await answer(ask, { askFlags: [...names] });
  if (!("flags" in reply))
    throw new Error("the map data builder asked for flags and was answered go");
  const known = new Set(names.filter((_, i) => reply.flags[i]));
  return (name) => known.has(name);
}

function wares(version: { keeper?: string; soldOut?: string[] }, reads: Placements): { item: string; sold: boolean }[] {
  const [keeper] = references(version.keeper ?? "").flatMap((r) => reads.resolve(r) ?? []);
  if (!keeper)
    return [];
  const index = (p: Placed) => (typeof p.params[GAME.shopItemIndex] === "number"
    ? p.params[GAME.shopItemIndex] as number : 0);
  const sale = [...new Set(keeper.links)].flatMap((id) => {
    const p = reads.inMap(keeper.map, id);
    return p && WARE.test(p.actor) ? [p] : [];
  }).sort((a, b) => index(a) - index(b));
  const sold = new Set<number>();
  for (const ref of version.soldOut ?? [])
    for (const board of references(ref).flatMap((r) => reads.resolve(r) ?? [])) {
      const distances = sale.map((it) => Math.hypot(...it.at.map((c, q) => c - board.at[q])));
      const near = distances.reduce((best, d, i) => (d < distances[best] ? i : best), 0);
      if (distances.length && distances[near] < RULES.soldNear)
        sold.add(near);
    }
  return sale.map((p, i) => ({ item: p.actor, sold: sold.has(i) }));
}

class Finisher {
  readonly #pictures = new Map<string, Promise<string | undefined>>();
  readonly #names = new Map<string, Promise<string | undefined>>();

  constructor(readonly labels: Labels, readonly reads: Placements) {}

  async #pic(item: string): Promise<{ pic?: string }> {
    const pic = await cached(this.#pictures, item, () => this.labels.picture(item));
    return pic ? { pic } : {};
  }

  async #stock(stock: Stock[]): Promise<Stock[]> {
    return Promise.all(stock.map(async (s) => ({ ...s, ...await this.#pic(s.item),
      ...(s.or ? { or: { ...s.or, ...await this.#pic(s.or.item) } } : {}) })));
  }

  async #shop(versions: NonNullable<RowExtras["shop"]>): Promise<Version[]> {
    return Promise.all(versions.map(async (v) => {
      const items = v.stock ? v.stock.map((item) => ({ item, sold: false })) : wares(v, this.reads);
      return { pages: v.pages, ...(v.when === undefined ? {} : { when: v.when, not: !!v.not, exp: !!v.exp }),
        items: await Promise.all(items.map(async (it) => {
          const name = await cached(this.#names, it.item, () => this.labels.wareName(it.item)) ?? it.item;
          return { item: it.item, name, ...await this.#pic(it.item), ...(it.sold ? { sold: true as const } : {}) };
        })) };
    }));
  }

  async finish(m: Made) {
    const row = m.row, extras = m.extras;
    if (row.kind === "chest" && !row.members) {
      chestFacts(m);
      if (row.drop)
        Object.assign(row, await this.#pic(row.drop));
      if (row.instead)
        Object.assign(row.instead, await this.#pic(row.instead.item));
    }
    if (row.kind === "grotto")
      row.counts = Object.fromEntries(Object.entries(m.inside).flatMap(([kind, placed]) => {
        const perMap = new Map<string, number>();
        placed.forEach((p) => perMap.set(p.map, (perMap.get(p.map) ?? 0) + 1));
        return perMap.size ? [[kind, Math.max(...perMap.values())]] : [];
      }));
    if (extras.scrubs)
      row.scrubs = extras.scrubs;
    if (row.kind === "scrub") {
      const stock = await this.#stock(stockOf(m.places[0], extras));
      if (stock.length)
        row.stock = stock;
      const [other] = references(extras.bottle?.ref ?? "").flatMap((r) => this.reads.resolve(r) ?? []);
      if (extras.bottle && other)
        row.bottle = { flags: extras.bottle.flags, stock: await this.#stock(stockOf(other, {})) };
    }
    if (extras.shop)
      row.shop = await this.#shop(extras.shop);
    if (row.kind === "gift" && m.places[0])
      row.who = m.places[0].actor;
  }
}

async function laidOut(maker: PageMaker, keys: readonly string[], ask: Ask, progress: Progress) {
  for (const [i, key] of keys.entries()) {
    for (const holder of maker.begin(key)) {
      const p = maker.prepare(key, holder);
      maker.finish(p, layOut(p.job, RULES));
    }
    progress("layout", (i + 1) / keys.length);
    if ((i + 1) % PAGES_A_TURN === 0)
      await pause(ask);
  }
}

function addPageFacts(key: string, page: Page, entry: Entry, dungeons: ReadonlyMap<string, string>,
  has: (name: string) => boolean) {
  page.lv = pageLevel(key);
  if (isDungeon(entry)) {
    page.ys = floorHeights(entry).map((y) => Number(y.toFixed(1)));
    page.low = minFloor(entry);
  }
  if (key in BOSSES)
    page.boss = BOSSES[key];
  const { compass, dungeonMap } = heldFlags(key, dungeons);
  if (compass && has(compass))
    page.compass = compass;
  if (dungeonMap && has(dungeonMap))
    page.dungeonMap = dungeonMap;
}

export async function built(catalogue: readonly CatalogueRow[], ask: Ask, progress: Progress): Promise<Built> {
  const problems = new Problems(), own = ownLines(textSync(LINES));
  const { pages, scales, dungeons } = await readPages(problems, progress);
  if (!pages.size)
    throw new Error("the game's map pages can't be read: no map data");
  const reads = new Placements();
  wantedReads(reads, own, catalogue, pages);
  const report = reporter("reads", progress);
  await reads.read((map, e) => problems.refused(`the placements of ${map}`)(e), () => report(reads.progress));
  const resolver = new Resolver(reads);
  own.forEach((line) => resolver.line(line));
  if (resolver.lost.size)
    warn(`the game's maps lack places ${resolver.lost.size} lines name: ${[...resolver.lost].join(", ")}`);
  await pause(ask);
  const rows = rowsOf(catalogue, own, resolver), byId = new Map(rows.map((m) => [m.row.id, m]));
  const heartFlags = new Map(catalogue.flatMap((c) => (c.heartFlag ? [[c.id, c.heartFlag] as const] : [])));
  const index = indexOf(rows, heartFlags);
  const inGrottos = new Set(rows.flatMap((m) => (m.row.kind === "grotto"
    ? [...(m.row.prizes ?? []).filter((p) => byId.get(p)?.row.kind === "chest"), ...(m.extras.scrubs ?? [])
      .map((s) => s.row)] : [])));
  const keys = [...pages.keys()];
  const held = keys.flatMap((key) => Object.values(heldFlags(key, dungeons)));
  const opened = rows.flatMap((m) => (m.row.kind === "chest" && !m.row.members
    ? m.places.map((p) => openedFlag(p.id)) : []));
  const has = await existing(ask, [...new Set([...held, ...opened])]);
  const finisher = new Finisher(new Labels((what) => problems.refused(what)), reads);
  const labelled = reporter("labels", progress);
  let finished = 0;
  await Promise.all(rows.map(async (m) => {
    await finisher.finish(m);
    labelled(++finished / rows.length);
  }));
  const landings = new Landings(new PageAreas(pages), inGrottos);
  rows.forEach((m) => landings.add(m));
  const maker = new PageMaker(pages, scales, landings, index, reads, (placement) => has(openedFlag(placement)));
  await laidOut(maker, keys, ask, progress);
  const laid: Record<string, Page> = {};
  for (const key of keys) {
    laid[key] = maker.page(key);
    addPageFacts(key, laid[key], pages.get(key) ?? {}, dungeons, has);
  }
  debug(`the game's map data read: ${rows.length} rows, ${keys.length} pages`);
  const model: Model = { rows: rows.map((m) => m.row), lines: resolver.lines, pages: laid };
  return { model, complete: problems.complete };
}

export async function delivered({ model, complete }: Built, ask: Ask, progress: Progress): Promise<FromBuilder> {
  const rows = [...model.rows], lines = Object.entries(model.lines), keys = Object.keys(model.pages);
  const parts = Math.ceil(rows.length / ROWS_A_MESSAGE) + Math.ceil(lines.length / LINES_A_MESSAGE) +
    Math.ceil(keys.length / PAGES_A_MESSAGE);
  let part = 0;
  const deliver = (message: FromBuilder) => {
    progress("delivery", part++ / parts);
    return answer(ask, message);
  };
  while (rows.length)
    await deliver({ rows: rows.splice(0, ROWS_A_MESSAGE) });
  while (lines.length)
    await deliver({ lines: lines.splice(0, LINES_A_MESSAGE) });
  while (keys.length)
    await deliver({ pages: keys.splice(0, PAGES_A_MESSAGE).map((key) => [key, model.pages[key]]) });
  return { done: true, complete };
}
