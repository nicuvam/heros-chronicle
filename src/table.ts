import { LimitError } from "longshot";
import { flagChanged, mapLoaded, state } from "longshot/game";
import { checked, granted } from "longshot/items";
import { save } from "longshot/storage";
import { cached } from "./cached.ts";
import { CATEGORIES, entryRecord, hasDone, ICON_TABLE, KINDS, levelKey, levelName, PAGES, RECORDS, record,
  TOTALS_SWITCH, type Rec } from "./data.ts";
import { readView, writeGame } from "./game-memory.ts";
import { ICON_READS_PER_FRAME, PLACEMENT_READS_PER_FRAME, TRICKLE_PER_FRAME } from "./limits.ts";
import { debug, orIfRefused, warn } from "./log.ts";
import { masterOn, onMaster } from "./master.ts";
import type { OptionId } from "./option-list.ts";
import { isOn, onOpt } from "./options.ts";
import { onPins, pinnedIds } from "./pins.ts";
import { iconValues, onMinimap } from "./shown.ts";
import { forgetPlacements, inPlay, placementChecked, placementReads } from "./status.ts";

type Entry = { rec: Rec; plainIcon: number; doneIcon: number | null; flags: Set<string> };

const ITEM_FLAG_PREFIX = "IsGet.";
const { at: TABLE_AT, size: TABLE_SIZE, pauseMapBit: PAUSE_MAP_BIT, minimapBit: MINIMAP_BIT } = ICON_TABLE;

const TABLE_OPTIONS = [...new Set([...Object.values(KINDS).map((k) => k.setting), ...Object.values(CATEGORIES)])]
  .filter((s): s is OptionId => !!s);

const hasIcon = (r: Rec): r is Rec & { ix: number } => r.ix !== undefined;
const entries: Entry[] = RECORDS.filter(hasIcon).map((rec) =>
  ({ rec, plainIcon: rec.ix, doneIcon: hasDone(rec.kind) ? rec.ix + 1 : null, flags: new Set<string>() }));

const byPlacement = new Map<string, Entry[]>();
const byItem = new Map<string, Entry[]>();
const byGameFlag = new Map<string, Entry[]>();
const byLevel = new Map<string, Entry[]>();
const entryOf = new Map(entries.map((e) => [e.rec.id, e]));

function index(map: Map<string, Entry[]>, key: string | undefined, e: Entry) {
  if (!key)
    return;
  const list = cached(map, key, (): Entry[] => []);
  if (!list.includes(e))
    list.push(e);
}

function indexFlag(e: Entry, flag: string | undefined) {
  if (!flag)
    return;
  if (flag.startsWith(ITEM_FLAG_PREFIX)) {
    index(byItem, flag.slice(ITEM_FLAG_PREFIX.length), e);
    return;
  }
  index(byGameFlag, flag, e);
  e.flags.add(flag);
}

function indexRecord(e: Entry, r: Rec | undefined) {
  index(byPlacement, r?.placement, e);
  indexFlag(e, r?.flag);
  indexFlag(e, r?.opened);
}

for (const e of entries) {
  indexRecord(e, e.rec);
  for (const p of e.rec.prizes ?? []) {
    const inside = p.rec ? record(p.rec) : undefined;
    if (inside)
      indexRecord(e, inside);
    else if (!p.exp)
      indexFlag(e, p.flag);
  }
  for (const m of e.rec.members ?? [])
    indexRecord(e, record(m));
}

for (const pg of Object.values(PAGES)) {
  if (!pg.lv)
    continue;
  for (const id of [...pg.list, ...pg.floors.flat()]) {
    const e = entryOf.get(entryRecord(id)?.id ?? "");
    if (e)
      index(byLevel, levelKey(pg.lv), e);
  }
}

const wanted = new Uint8Array(TABLE_SIZE);
const sent = new Uint8Array(TABLE_SIZE);
let dirtyFrom = TABLE_SIZE, dirtyTo = -1;
let tableRead = false;
let refreshAt = entries.length;
let trickleAt = 0;
const arrivals: Entry[] = [];
let broken = false;
let pinned = pinnedIds();
let totalsSent = -1;
let ageNow = state().age;
let levelNow = "";
let watching: { off(): void }[] = [];
const unwatchable = new Set<string>();

function setIconByte(icon: number, bits: number) {
  wanted[icon] = bits;
  if (bits !== sent[icon]) {
    dirtyFrom = Math.min(dirtyFrom, icon);
    dirtyTo = Math.max(dirtyTo, icon);
  }
}

const iconByte = (pauseMap: number, minimap: number) => (pauseMap << PAUSE_MAP_BIT) | (minimap << MINIMAP_BIT);

function updateIcons(e: Entry) {
  if (broken || !tableRead)
    return;
  const map = iconValues(e.rec), mini = onMinimap(e.rec, map, pinned.has(e.rec.id));
  setIconByte(e.plainIcon, iconByte(map[0], mini[0]));
  if (e.doneIcon)
    setIconByte(e.doneIcon, iconByte(map[1], mini[1]));
}

function refresh() {
  refreshAt = 0;
}

function readTable(): boolean {
  tableRead = true;
  const v = readView(TABLE_AT, TABLE_SIZE);
  if (!v) {
    warn(`the map's icon table at 0x${TABLE_AT.toString(16)} can't be read: the mod's icons stay off, and the game's ` +
      "own places with them, as whenever this script does not run");
    return false;
  }
  sent.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  return true;
}

function writeTotals() {
  const v = masterOn() && isOn("totals") ? 1 : 0;
  if (v === totalsSent || !writeGame(TOTALS_SWITCH, new Uint8Array([v])))
    return;
  totalsSent = v;
  debug(`the counters' totals ${v ? "shown" : "as the game's"}`);
}

function writeTable() {
  if (dirtyTo < dirtyFrom || !writeGame(TABLE_AT + dirtyFrom, wanted.slice(dirtyFrom, dirtyTo + 1)))
    return;
  sent.set(wanted.subarray(dirtyFrom, dirtyTo + 1), dirtyFrom);
  dirtyFrom = TABLE_SIZE;
  dirtyTo = -1;
}

function updateSomeIcons() {
  if (refreshAt < entries.length) {
    const readBefore = placementReads();
    for (const end = Math.min(entries.length, refreshAt + ICON_READS_PER_FRAME);
      refreshAt < end && placementReads() - readBefore < PLACEMENT_READS_PER_FRAME; refreshAt++)
      updateIcons(entries[refreshAt]);
  } else if (arrivals.length) {
    for (const e of arrivals.splice(0, ICON_READS_PER_FRAME))
      updateIcons(e);
  } else if (entries.length) {
    for (let n = 0; n < TRICKLE_PER_FRAME; n++, trickleAt = (trickleAt + 1) % entries.length)
      updateIcons(entries[trickleAt]);
  }
}

export function syncIcons() {
  if (broken)
    return;
  if (!tableRead && !readTable()) {
    broken = true;
    return;
  }
  const st = state();
  if (inPlay(st.mode)) {
    if (st.age !== ageNow) {
      ageNow = st.age;
      if (isOn("this_age"))
        refresh();
    }
    updateSomeIcons();
  }
  writeTotals();
  writeTable();
}

export function stopIcons() {
  broken = true;
}

function watchFlag(level: string, name: string): boolean {
  return orIfRefused(() => {
    watching.push(flagChanged.on(() => {
      for (const e of byGameFlag.get(name) ?? [])
        updateIcons(e);
    }, { flag: name }));
    return true;
  }, (e) => {
    if (e instanceof LimitError) {
      warn(`${level}: no more of the game's flags can be watched, the rest read a few a frame`, e);
      return false;
    }
    unwatchable.add(name);
    warn(`the game's flag ${name} can't be watched, read a few a frame`, e);
    return true;
  });
}

function enterLevel(map: string | null) {
  const level = levelName(map);
  if (level === levelNow)
    return;
  levelNow = level;
  for (const w of watching)
    w.off();
  watching = [];
  const here = byLevel.get(level) ?? [];
  const names = new Set(here.flatMap((e) => [...e.flags]));
  for (const name of names)
    if (!unwatchable.has(name) && !watchFlag(level, name))
      break;
  arrivals.splice(0, arrivals.length, ...here);
}

save.loaded.on(() => {
  forgetPlacements();
  pinned = pinnedIds();
  refresh();
});

checked.on((ev) => {
  placementChecked(ev.id, ev.resets);
  for (const e of byPlacement.get(ev.id) ?? [])
    updateIcons(e);
});

granted.on((ev) => {
  for (const e of byItem.get(ev.item) ?? [])
    updateIcons(e);
});

mapLoaded.on((ev) => enterLevel(ev.map));
enterLevel(state().map);

onMaster(refresh);
onOpt([...TABLE_OPTIONS, "this_age", "minimap"], refresh);
onPins(() => {
  const was = pinned;
  pinned = pinnedIds();
  for (const id of new Set([...was, ...pinned])) {
    const e = entryOf.get(id);
    if (e && was.has(id) !== pinned.has(id))
      updateIcons(e);
  }
});

refresh();
