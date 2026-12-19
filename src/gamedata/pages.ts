import { cached } from "../cached.ts";
import { distXz, groupKey, type HolderJob, type HolderLayout, type Icon, type Px } from "./layout.ts";
import { references } from "./lines.ts";
import { actorIdOf, bossRoomEntrances, dungeonFloor, entries, type Entry, floorsOf, type Holder, holders, idOf,
  instanceIdOf, isDungeon, minFloor, nameOf, numberOf, spotOf, survey, typeOf } from "./mapparam.ts";
import type { KindName, Page, PageMark, Row, Spot } from "./model.ts";
import type { Placed, Placements } from "./placements.ts";
import { GAME, GROUPS, RULES, type RowExtras } from "./tables.ts";

export type Made = { row: Row; index: number; extras: RowExtras; places: Placed[]; inside: Record<string, Placed[]> };
type Landing = { made: Made; at: Spot; map: string; id: string };
type Native = { made: Made; at: Spot; original: Spot; listed: boolean };
type Prepared = { key: string; holder: Holder; ticks: PageMark[]; native: Native[]; job: HolderJob;
  firsts: [made: Made, at: Spot][]; collect: [made: Made, at: Spot][]; beside?: number[] };
type Area = [x0: number, x1: number, z0: number, z1: number];
type Index = {
  skulls: Map<string, Made>; hearts: Map<string, Made>; heartsByFlag: Map<string, Made>; chests: Map<string, Made>;
  places: Map<string, Made>; containers: Map<string, Made>; byId: Map<string, Made>; groups: Map<string, string>;
};

const BOSS_ROOM = 0, HAND_DIGITS = 2, SPOT_DIGITS = 1;
const HEART_HASHES = ["HeartPieceHash0", "HeartPieceHash1"], FLAG_HEART = 2;
const FACILITY = "Facility", TBOX = "TBox", ICON_TYPE = "IconType", SIGNS = "CollectSign", HEARTS = "CollectHeart";
const PLAYER_ICONS = "PlayerIconAnchor";
const ON_THE_MAPS_LISTS = new Set<KindName>(["skull", "heart", "place", "container"]);
const NO_EXTRA = [0, 0, 0, 0];
const AGE = /_(Child|Adult)$/;

const rounded = (v: number, digits: number) => Number(v.toFixed(digits));
const handSpot = (at: Spot, by: Spot) => at.map((v, i) => rounded(v + (by[i] ?? 0), HAND_DIGITS));
const xz = (at: Spot) => [rounded(at[0], SPOT_DIGITS), rounded(at[2], SPOT_DIGITS)];
const prizeHearts = (f: Entry) => HEART_HASHES.map((k) => idOf(f[k])).filter(Boolean);
const byRow = (a: { made: Made }, b: { made: Made }) => a.made.index - b.made.index;
const isBossRoom = (f: Entry) => numberOf(f, ICON_TYPE) === BOSS_ROOM;
const ageOf = (page: string) => AGE.exec(page)?.[0] ?? "";
const areaOf = (page: string) => page.replace(AGE, "");

export function pageLevel(page: string): string {
  const area = areaOf(page), whole = Object.keys(RULES.split).find((big) => RULES.split[big].includes(area));
  return whole ? `${whole}${ageOf(page)}` : page;
}

function bossRoomSide(page: Entry, door: Spot): [number, number] {
  const near = bossRoomEntrances(page).reduce<Spot | null>((a, e) => (a && distXz(a, door) <= distXz(e, door) ? a : e),
    null);
  if (!near)
    return [0, 0];
  const dx = near[0] - door[0], dz = near[2] - door[2];
  return Math.abs(dx) >= Math.abs(dz) ? [dx < 0 ? -1 : 1, 0] : [0, dz < 0 ? -1 : 1];
}

function knownAs(row: Row, ids: readonly string[]) {
  for (const id of ids)
    if (id && !row.placements?.includes(id))
      (row.placements ??= []).push(id);
}

function withGuide(row: Row, at: Spot, page: string) {
  const here = at.map((v) => rounded(v, SPOT_DIGITS));
  (row.spots ??= {})[page] = here;
  row.w ??= here;
  row.lv ??= pageLevel(page);
}

export class PageAreas {
  readonly #areas = new Map<string, Area>();

  constructor(readonly pages: ReadonlyMap<string, Entry>) {}

  area(page: string): Area {
    return cached(this.#areas, page, (): Area => {
      const at = survey(this.pages.get(page) ?? {});
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < at.length; i += 2) {
        x0 = Math.min(x0, at[i]);
        x1 = Math.max(x1, at[i]);
        z0 = Math.min(z0, at[i + 1]);
        z1 = Math.max(z1, at[i + 1]);
      }
      const extra = RULES.areaExtra[areaOf(page)] ?? NO_EXTRA, margin = RULES.areaMargin;
      return [x0 - margin - extra[0], x1 + margin + extra[1], z0 - margin - extra[2], z1 + margin + extra[3]];
    });
  }

  outside(page: string, t: Spot): number {
    const [x0, x1, z0, z1] = this.area(page);
    return Math.max(x0 - t[0], t[0] - x1, z0 - t[2], t[2] - z1, 0);
  }

  pageOf(map: string, t: Spot): string {
    const parts = (RULES.split[areaOf(map)] ?? []).map((o) => `${o}${ageOf(map)}`).filter((k) => this.pages.has(k));
    let best: [size: number, key: string] | null = null;
    for (const k of parts) {
      const [x0, x1, z0, z1] = this.area(k), size = (x1 - x0) * (z1 - z0);
      if (x0 <= t[0] && t[0] <= x1 && z0 <= t[2] && t[2] <= z1 && (!best || size < best[0]))
        best = [size, k];
    }
    if (best)
      return best[1];
    if (!parts.length || this.outside(map, t) <= 0)
      return map;
    return [map, ...parts].reduce((a, k) => (this.outside(k, t) < this.outside(a, t) ? k : a));
  }

  drawnAt(map: string, page: string, t: Spot, kind: string): Spot {
    if (!RULES.anchored.includes(kind) || this.outside(page, t) <= 0)
      return t;
    const near = entries(this.pages.get(map) ?? {}, PLAYER_ICONS).map(spotOf)
      .filter((a) => distXz(a, t) < RULES.warpAnchorNear);
    return near.length ? [...near.reduce((a, q) => (distXz(q, t) < distXz(a, t) ? q : a))] : t;
  }

  far(page: string, t: Spot): boolean {
    return this.outside(page, t) > RULES.offPage;
  }
}

const landingsKey = (page: string, floor: number | null) => `${page}|${floor}`;

export class Landings {
  readonly #at = new Map<string, { chests: Landing[]; things: Landing[]; grottos: Landing[] }>();

  constructor(readonly areas: PageAreas, readonly inGrottos: ReadonlySet<string>) {}

  #of(page: string, floor: number | null) {
    return cached(this.#at, landingsKey(page, floor), () => ({ chests: [], things: [], grottos: [] }));
  }

  add(m: Made) {
    if (m.row.members || this.inGrottos.has(m.row.id) || ON_THE_MAPS_LISTS.has(m.row.kind))
      return;
    if (m.row.kind === "grotto") {
      for (const p of m.places)
        this.#of(this.areas.pageOf(p.map, p.at), null).grottos.push({ made: m, at: p.at, map: p.map, id: p.id });
    } else {
      for (const p of m.places)
        this.#land(m, p);
    }
    for (const map of m.extras.marks ?? []) {
      const p = m.places.find((q) => q.map === map);
      if (p && this.areas.pages.has(map) && !this.#of(map, null).chests.some((l) => l.made === m))
        this.#of(map, null).chests.push({ made: m, at: p.at, map, id: p.id });
    }
  }

  #land(m: Made, p: Placed) {
    const areas = this.areas, level = areas.pages.get(p.map), by = m.extras.by;
    if (!level)
      return;
    if (isDungeon(level)) {
      if (m.row.kind !== "chest")
        this.#of(p.map, dungeonFloor(level, p.at, p.params[GAME.roomIndex])).things.push({ made: m, at: p.at,
          map: p.map, id: p.id });
      return;
    }
    if (m.row.kind === "chest") {
      const page = areas.pageOf(p.map, p.at);
      if (!areas.far(page, p.at))
        this.#of(page, null).chests.push({ made: m, at: p.at, map: p.map, id: p.id });
      return;
    }
    const page = m.extras.ownPage ? p.map : areas.pageOf(p.map, p.at);
    const t = by ? handSpot(p.at, by) : areas.drawnAt(p.map, page, p.at, m.row.kind);
    if (!areas.far(page, t))
      this.#of(page, null).things.push({ made: m, at: t, map: p.map, id: p.id });
  }

  on(page: string, floor: number | null) {
    const found = this.#at.get(landingsKey(page, floor));
    return { chests: [...found?.chests ?? []].sort(byRow), things: [...found?.things ?? []].sort(byRow),
      grottos: [...found?.grottos ?? []].sort(byRow) };
  }
}

export class PageMaker {
  readonly #built = new Map<string, Page>();

  constructor(readonly pages: ReadonlyMap<string, Entry>, readonly scales: ReadonlyMap<string, number>,
    readonly landings: Landings, readonly index: Index, readonly reads: Placements,
    readonly opened: (placement: string) => boolean) {}

  begin(key: string): Holder[] {
    this.#built.set(key, { things: [] });
    return holders(this.pages.get(key) ?? {});
  }

  prepare(key: string, holder: Holder): Prepared {
    const page = this.pages.get(key) ?? {};
    const facs = entries(holder.at, FACILITY), scale = this.scales.get(key) ?? 1, floored = isDungeon(page);
    const ticks: PageMark[] = [];
    for (const f of facs) {
      const place = this.index.places.get(nameOf(f));
      if (!place)
        continue;
      knownAs(place.row, [instanceIdOf(f)]);
      place.row.icon ??= numberOf(f, ICON_TYPE);
      const [x, z] = xz(spotOf(f));
      ticks.push([place.row.id, x, z, ...this.#floor(key, holder)] as PageMark);
    }
    const icons: Icon[] = [], firsts: [Made, Spot][] = [], seen = new Set<string>();
    const add = (m: Made, at: Spot) => {
      if (seen.has(m.row.id))
        return;
      seen.add(m.row.id);
      icons.push([m.row.id, m.row.kind, at]);
      firsts.push([m, at]);
    };
    const container = this.index.containers.get(key), boss = facs.find(isBossRoom);
    let beside: number[] | undefined;
    if (container && boss) {
      beside = RULES.containerBesideBossPx.map((px) => px / scale);
      const t = spotOf(boss), [sideX, sideZ] = bossRoomSide(page, t), away = RULES.bossIconAwayPx / scale;
      add(container, [t[0] + sideX * away + beside[0], t[1], t[2] + sideZ * away + beside[1]]);
    }
    const collect: [Made, Spot][] = [];
    const apart = this.#collectibles(holder, facs, scale, (m, at, own) => {
      collect.push([m, own]);
      add(m, at);
    });
    const here = this.landings.on(key, holder.floor);
    const grottos = !floored && holder.floor === null ? here.grottos : [];
    for (const g of grottos)
      if (!(g.made.inside.stage ?? []).some((p) => p.map === g.map))
        add(g.made, g.at);
    const native: Native[] = [];
    for (const { made, at, listedAt, id } of this.#chests(holder, here.chests, floored))
      if (this.opened(id))
        native.push({ made, at: listedAt ?? at, original: at,
          listed: listedAt !== undefined || holder.floor !== null });
      else
        add(made, at);
    for (const t of holder.floor === null && floored ? [] : here.things)
      add(t.made, t.at);
    const tallied = this.#tallied(grottos.map((g) => g.made));
    const kept = icons.filter(([row]) => !tallied.has(row));
    const fixed: Px[] = facs.map((f) => [spotOf(f), isBossRoom(f) ? RULES.bossPx : RULES.placePx]);
    const drawn: Record<string, Spot> = {};
    for (const [row, , at] of kept) {
      const by = this.index.byId.get(row)?.extras.drawn;
      if (by)
        drawn[row] = handSpot(at, by);
    }
    const groups: Record<string, string> = {}, onHolder = new Set(kept.map(([row]) => row));
    for (const [members, group] of this.index.groups)
      if ((GROUPS[group] ?? []).every((id) => onHolder.has(id)))
        groups[members] = group;
    const job: HolderJob = { scale, fixed, native: native.map((n) => ({ at: n.at, listed: n.listed })),
      spread: native.length && holder.floor === null ? { middle: this.#square(key), stepPx: RULES.squarePx[areaOf(key)]
        ?? RULES.nudgePx } : null, icons: kept, drawn, apart: [...apart], groups };
    return { key, holder, ticks, native, job, firsts: firsts.filter(([m]) => !tallied.has(m.row.id)), collect,
      ...(beside ? { beside } : {}) };
  }

  #collectibles(holder: Holder, facs: Entry[], scale: number, add: (m: Made, at: Spot, own: Spot) => void):
    Set<string> {
    for (const s of entries(holder.at, SIGNS)) {
      const skull = this.index.skulls.get(instanceIdOf(s));
      if (skull)
        add(skull, spotOf(s), spotOf(s));
    }
    const onBadge = new Map<string, Spot>();
    for (const f of facs)
      prizeHearts(f).forEach((x, j) => {
        const t = spotOf(f), right = RULES.badgePx[0] + j * RULES.badgeStepPx[0];
        const up = RULES.badgePx[1] + j * RULES.badgeStepPx[1];
        onBadge.set(x, [t[0] + right / scale, t[1], t[2] - up / scale]);
      });
    const apart = new Set<string>();
    for (const c of entries(holder.at, HEARTS)) {
      const heart = this.#heartOf(c), id = instanceIdOf(c);
      if (!heart)
        continue;
      knownAs(heart.row, [id, actorIdOf(c)]);
      if (onBadge.has(id))
        apart.add(heart.row.id);
      add(heart, onBadge.get(id) ?? spotOf(c), spotOf(c));
    }
    return apart;
  }

  #heartOf(c: Entry): Made | undefined {
    return typeOf(c) === FLAG_HEART ? this.index.heartsByFlag.get(nameOf(c)) : this.index.hearts.get(actorIdOf(c));
  }

  *#chests(holder: Holder, landed: Landing[], floored: boolean) {
    if (holder.floor !== null) {
      for (const t of entries(holder.at, TBOX)) {
        const id = instanceIdOf(t), made = this.index.chests.get(id);
        if (made && made.row.drop !== GAME.heartPiece)
          yield { made, at: spotOf(t), listedAt: undefined, id };
      }
      return;
    }
    if (floored)
      return;
    const listed = new Map(entries(holder.at, TBOX).map((t) => [instanceIdOf(t), spotOf(t)]));
    for (const l of landed)
      if (l.made.row.drop !== GAME.heartPiece)
        yield { made: l.made, at: l.at, listedAt: listed.get(l.id), id: l.id };
  }

  #square(key: string): number[] | null {
    const s = RULES.squares[key], [ref] = s ? references(s.at) : [];
    const p = ref ? this.reads.resolve(ref) : undefined;
    return p && s ? [rounded(p.at[0] + s.by[0], HAND_DIGITS), rounded(p.at[2] + s.by[1], HAND_DIGITS)] : null;
  }

  #tallied(grottos: Made[]): Set<string> {
    const tallied = new Set<string>();
    for (const g of grottos)
      for (const prize of g.row.prizes ?? []) {
        const kind = this.index.byId.get(prize)?.row.kind;
        if (kind && RULES.tallied.includes(kind))
          tallied.add(prize);
      }
    return tallied;
  }

  #begun(key: string): Page {
    const page = this.#built.get(key);
    if (!page)
      throw new Error(`the page ${key} was not begun`);
    return page;
  }

  #floor(key: string, holder: Holder): number[] {
    return holder.floor === null ? [] : [minFloor(this.pages.get(key) ?? {}) + holder.floor];
  }

  finish(p: Prepared, layout: HolderLayout) {
    const page = this.#begun(p.key), floor = this.#floor(p.key, p.holder);
    const thing = (row: string, at: Spot): PageMark => [row, ...xz(at), ...floor] as PageMark;
    p.native.forEach((n, i) => {
      n.made.row.tb = 1;
      withGuide(n.made.row, n.original, p.key);
      page.things.push(thing(n.made.row.id, layout.native[i]));
    });
    for (const [m, at] of p.firsts)
      withGuide(m.row, at, p.key);
    for (const [group, middle] of layout.middles) {
      const g = this.index.byId.get(group);
      if (!g)
        throw new Error(`the layout made ${group}, a group the list does not have`);
      withGuide(g.row, middle, p.key);
    }
    page.things.push(...layout.icons.map(([row, at]) => thing(row, at)), ...p.ticks);
    if (p.collect.length)
      (page.collect ??= []).push(...p.collect.map(([m, at]) => thing(m.row.id, at)));
    if (p.holder.floor === null && p.job.apart.length && !floorsOf(this.pages.get(p.key) ?? {}).length)
      page.badges = p.job.apart;
    if (p.beside)
      page.beside = p.beside.map((v) => rounded(v, HAND_DIGITS));
  }

  page(key: string): Page {
    return this.#begun(key);
  }
}

export function indexOf(made: readonly Made[], heartFlags: ReadonlyMap<string, string>): Index {
  const index: Index = { skulls: new Map(), hearts: new Map(), heartsByFlag: new Map(), chests: new Map(),
    places: new Map(), containers: new Map(), byId: new Map(), groups: new Map() };
  const by: Partial<Record<KindName, Map<string, Made>>> = { skull: index.skulls, heart: index.hearts,
    chest: index.chests };
  for (const m of made) {
    index.byId.set(m.row.id, m);
    const kind = m.row.kind, byPlacement = by[kind], flag = heartFlags.get(m.row.id);
    if (flag)
      index.heartsByFlag.set(flag, m);
    if (m.row.members)
      index.groups.set(groupKey(kind, m.row.members), m.row.id);
    else if (byPlacement)
      (m.row.placements ?? []).forEach((id) => byPlacement.set(id, m));
    else if (kind === "place" && m.extras.found)
      index.places.set(m.extras.found, m);
    else if (kind === "container" && m.places[0])
      index.containers.set(m.places[0].map, m);
  }
  return index;
}
