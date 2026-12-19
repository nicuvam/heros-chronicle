import type { Spot } from "./model.ts";

export type Entry = { readonly [key: string]: unknown };
export type Holder = { at: Entry; floor: number | null };

const FLOORS = "Floor", FLOOR_Y = "TransY", MIN_FLOOR = "MinFloor", ROOMS = "Room", TRANS = "Trans";
const BOSS_ROOM_ID = "BossRoomId", ENTRANCES = "Entrance";
const NAME = "GameDataHashName", INSTANCE_ID = "InstanceID", ACTOR_HASH = "ActorHash", TYPE = "Type";
const NO_ID = /^0*$/, Y = 1;

const isEntry = (v: unknown): v is Entry => !!v && typeof v === "object" && !Array.isArray(v);

export function entries(at: Entry, list: string): Entry[] {
  const v = at[list];
  return Array.isArray(v) ? v.filter(isEntry) : [];
}

function byIndex(at: Entry, list: string, index: unknown): Entry | null {
  const v = at[list], item = Array.isArray(v) && typeof index === "number" ? v[index] : undefined;
  return isEntry(item) ? item : null;
}

export const isDungeon = (page: Entry) => FLOORS in page;
export const floorsOf = (page: Entry) => entries(page, FLOORS);
export const floorHeights = (page: Entry) => floorsOf(page).map((f) => numberOf(f, FLOOR_Y));
export const minFloor = (page: Entry) => numberOf(page, MIN_FLOOR);

export function bossRoomEntrances(page: Entry): Spot[] {
  const room = byIndex(page, ROOMS, page[BOSS_ROOM_ID]);
  return room ? entries(room, ENTRANCES).map(spotOf) : [];
}

export function holders(page: Entry): Holder[] {
  return [{ at: page, floor: null }, ...floorsOf(page).map((at, i) => ({ at, floor: i }))];
}

export function idOf(v: unknown): string {
  return typeof v === "string" && !NO_ID.test(v) ? v : "";
}

export const instanceIdOf = (e: Entry) => idOf(e[INSTANCE_ID]);
export const actorIdOf = (e: Entry) => idOf(e[ACTOR_HASH]);

export function spotOf(e: Entry): Spot {
  const t = e[TRANS];
  return Array.isArray(t) ? t.map((v) => (typeof v === "number" ? v : 0)) : [0, 0, 0];
}

export function nameOf(e: Entry): string {
  const name = e[NAME];
  return typeof name === "string" ? name : "";
}

export function numberOf(e: Entry, key: string, otherwise = 0): number {
  const v = e[key];
  return typeof v === "number" ? v : otherwise;
}

export const typeOf = (e: Entry) => numberOf(e, TYPE);

export function dungeonFloor(page: Entry, at: Spot, roomIndex: unknown): number {
  const ys = floorHeights(page), low = minFloor(page), y = at[Y];
  const below = ys.flatMap((t, j) => (t <= y ? [j] : []));
  let floor = below.length ? below.reduce((a, j) => (ys[j] > ys[a] ? j : a))
    : ys.reduce((a, t, j) => (t < ys[a] ? j : a), 0);
  const room = byIndex(page, ROOMS, roomIndex);
  const own = room && Array.isArray(room[FLOORS]) ? room[FLOORS] : [];
  if (own.length === 1 && typeof own[0] === "number" && own[0] - low >= 0 && own[0] - low < ys.length)
    floor = own[0] - low;
  return floor;
}

export function survey(page: Entry): number[] {
  const xz: number[] = [], stack: unknown[] = [page];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--)
        stack.push(v[i]);
    } else if (isEntry(v)) {
      if (TRANS in v) {
        const [x, , z] = spotOf(v);
        xz.push(x, z);
      }
      const values = Object.values(v);
      for (let i = values.length - 1; i >= 0; i--)
        stack.push(values[i]);
    }
  }
  return xz;
}
