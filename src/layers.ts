import { checked } from "longshot/items";
import { cached } from "./cached.ts";
import { PAGES, SWITCH_BITS, type Rec } from "./data.ts";
import { readView, writeGame } from "./game-memory.ts";
import { LAYER_WRITES_PER_FRAME } from "./limits.ts";
import { orIfRefused, warn } from "./log.ts";
import { CHEST_HIDDEN, chestAt, CHESTS, COMPASS_BYTE, HEART_TICK, ICONS_HEAD_BYTES, isNativeChest,
  layerList, MOD_SWITCHES_BYTE, pageOf, SKULL_TICK, TICK_INVISIBLE, TICK_TYPE, tickCollect, TICKS,
  tickSpot } from "./mapscreen.ts";
import { masterOn, onMaster } from "./master.ts";
import { ALL, GAME, LEFT, MINI_GAME, MINI_LEFT, MINI_PINNED, MINI_SAME } from "./option-list.ts";
import { modeOf, onOpt } from "./options.ts";
import { onPins, pinnedIds } from "./pins.ts";
import { iconsOf, isMinimap, mapScreens, onPageSetup, onScreenGone } from "./screens.ts";
import { gameChestIcons, gameChests, gameTicksShown, iconValues, minimapMode, onMinimap } from "./shown.ts";
import { gameRule } from "./status.ts";

const CHESTS_MINE = 1 << SWITCH_BITS.chests, TICKS_ON_MINIMAP = 1 << SWITCH_BITS.minimapTicks;
const BOSS_MINE = 1 << SWITCH_BITS.bossMine, BOSS_SHOWN = 1 << SWITCH_BITS.bossShown;
const TABLETS_MINE = 1 << SWITCH_BITS.tabletsMine, TABLETS_SHOWN = 1 << SWITCH_BITS.tabletsShown;

type OriginalTick = { type: number; invisible: number; x: number; z: number };
type Write = [address: number, bytes: number[]];

const due = new Set<number>();
const appliedAs = new Map<number, boolean>();
const hiddenTicks = new Map<number, Map<number, OriginalTick>>();
let allDue = false;
let writes = 0;

function put(...all: Write[]): boolean {
  if (writes + all.length > LAYER_WRITES_PER_FRAME) {
    writes = LAYER_WRITES_PER_FRAME;
    return false;
  }
  for (const [address, bytes] of all)
    if (!writeGame(address, new Uint8Array(bytes)))
      throw new Error("the mod's writes ran out before the map layers' own count did");
  writes += all.length;
  return true;
}

const u32Bytes = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

function hasCompass(head: DataView): boolean {
  return head.getUint8(COMPASS_BYTE) !== 0;
}

function minimapRow(minimap: boolean): number {
  return minimap ? minimapMode() : MINI_SAME;
}

function chestIcons(rec: Rec, compass: boolean): [number, number] {
  return gameChests() ? gameChestIcons(rec, compass) : iconValues(rec);
}

function chestShown(rec: Rec | undefined, compass: boolean, minimap: boolean, pinned: Set<string> | null): boolean {
  if (!rec)
    return false;
  const onMap = chestIcons(rec, compass);
  const shown = minimap ? onMinimap(rec, onMap, !!pinned?.has(rec.id)) : onMap;
  return !!(shown[0] || shown[1]);
}

function setChests(head: DataView, minimap: boolean): boolean {
  const m = minimapRow(minimap);
  if (m === MINI_GAME || (gameChests() && m === MINI_SAME))
    return false;
  const l = layerList(head, CHESTS);
  const pinned = m === MINI_PINNED ? pinnedIds() : null;
  const compass = gameChests() && hasCompass(head);
  for (let i = 0; l && i < l.n; i++) {
    const at = i * CHESTS.size;
    const hidden = chestShown(chestAt(l.view, at), compass, minimap, pinned) ? 0 : 1;
    if (l.view.getUint8(at + CHEST_HIDDEN) !== hidden && !put([l.start + at + CHEST_HIDDEN, [hidden]]))
      break;
  }
  return true;
}

function tabletBits(tablets: number): number {
  return tablets === GAME ? 0 : TABLETS_MINE | (tablets === ALL ? TABLETS_SHOWN : 0);
}

function mapSwitchByte(head: DataView, page: string, minimap: boolean, chestsMine: boolean): number {
  let v = chestsMine ? CHESTS_MINE : 0;
  const m = minimapRow(minimap);
  if (!masterOn() || m === MINI_GAME)
    return v;
  const boss = modeOf("bosses"), tablets = modeOf("tablets"), flag = PAGES[page]?.boss;
  const defeated = !!flag && gameRule(flag);
  if (m === MINI_SAME) {
    if (boss !== GAME)
      v |= BOSS_MINE | (boss === ALL || (boss === LEFT && !!flag && !defeated) ? BOSS_SHOWN : 0);
    v |= tabletBits(tablets);
  } else if (m === MINI_LEFT) {
    const bossShown = boss === GAME ? hasCompass(head) : boss === ALL || (boss === LEFT && !!flag);
    v |= BOSS_MINE | (bossShown && !defeated ? BOSS_SHOWN : 0);
    v |= tabletBits(tablets);
  } else {
    v |= BOSS_MINE | TABLETS_MINE;
  }
  return minimap && (m === MINI_SAME || m === MINI_PINNED) ? v | TICKS_ON_MINIMAP : v;
}

function stillAsHidden(view: DataView, at: number, original: OriginalTick): boolean {
  const spot = tickSpot(view, at);
  return view.getUint8(at + TICK_INVISIBLE) === 1 && view.getUint32(at + TICK_TYPE, true) === HEART_TICK
    && spot.x === original.x && spot.z === original.z;
}

function setTicks(screen: number, head: DataView, page: string, minimap: boolean) {
  const m = minimapRow(minimap);
  if (minimap && m !== MINI_SAME && m !== MINI_PINNED)
    return;
  const skulls = !gameTicksShown("skull"), hearts = !gameTicksShown("heart");
  const pinned = minimap && m === MINI_PINNED ? pinnedIds() : null;
  const collect = pinned ? PAGES[page]?.collect ?? [] : [];
  const hidden = cached(hiddenTicks, screen, () => new Map<number, OriginalTick>());
  const l = skulls || hearts || pinned || hidden.size ? layerList(head, TICKS) : null;
  for (let i = 0; l && i < l.n; i++) {
    const at = i * TICKS.size, address = l.start + at;
    let original = hidden.get(address);
    if (original && !stillAsHidden(l.view, at, original)) {
      hidden.delete(address);
      original = undefined;
    }
    const type = original?.type ?? l.view.getUint32(at + TICK_TYPE, true);
    const hiddenByGame = !original && type === HEART_TICK && l.view.getUint8(at + TICK_INVISIBLE) === 1;
    if (hiddenByGame)
      continue;
    let hide = (type === SKULL_TICK && skulls) || (type === HEART_TICK && hearts);
    if (!hide && pinned) {
      const c = tickCollect(collect, l.view, at);
      hide = !c || !pinned.has(c[0]);
    }
    if (hide && !original) {
      const invisible = l.view.getUint8(at + TICK_INVISIBLE);
      const asHeart: Write[] = type === SKULL_TICK ? [[address + TICK_TYPE, u32Bytes(HEART_TICK)]] : [];
      if (!put([address + TICK_INVISIBLE, [1]], ...asHeart))
        return;
      hidden.set(address, { type, invisible, ...tickSpot(l.view, at) });
    } else if (!hide && original) {
      if (!put([address + TICK_INVISIBLE, [original.invisible]], [address + TICK_TYPE, u32Bytes(original.type)]))
        return;
      hidden.delete(address);
    }
  }
}

function applyScreen(screen: number) {
  const icons = iconsOf(screen);
  if (!icons)
    return;
  const minimap = isMinimap(screen), head = readView(icons, ICONS_HEAD_BYTES);
  if (minimap === null || !head)
    throw new Error(`the map screen at 0x${screen.toString(16)} can't be read`);
  const page = pageOf(screen);
  appliedAs.set(screen, minimap);
  const chestsMine = setChests(head, minimap);
  const wanted = mapSwitchByte(head, page, minimap, chestsMine);
  if (head.getUint8(MOD_SWITCHES_BYTE) !== wanted)
    put([icons + MOD_SWITCHES_BYTE, [wanted]]);
  setTicks(screen, head, page, minimap);
  if (writes >= LAYER_WRITES_PER_FRAME)
    due.add(screen);
}

export function applyDueLayers() {
  if (allDue) {
    allDue = false;
    for (const s of mapScreens())
      due.add(s);
  }
  for (const [s, wasMinimap] of appliedAs) {
    const minimap = isMinimap(s);
    if (minimap !== null && minimap !== wasMinimap)
      due.add(s);
  }
  if (!due.size)
    return;
  const screens = [...due];
  due.clear();
  writes = 0;
  for (const s of screens)
    applyScreen(s);
}

function giveBack(): boolean {
  return orIfRefused(() => {
    for (const s of mapScreens()) {
      const icons = iconsOf(s);
      if (icons && !writeGame(icons + MOD_SWITCHES_BYTE, new Uint8Array([0])))
        return false;
    }
    return true;
  }, () => false);
}

export function giveLayersBack() {
  warn(giveBack()
    ? "the game's map layers given back to the game (the ticks the mod hid shown again from the map's next page)"
    : "the game's map layers left as the mod last set them");
}

onPageSetup((screen) => {
  due.add(screen);
  hiddenTicks.delete(screen);
});
onScreenGone((screen) => {
  due.delete(screen);
  appliedAs.delete(screen);
  hiddenTicks.delete(screen);
});
onOpt(null, () => {
  allDue = true;
});
onMaster(() => {
  allDue = true;
});
onPins(() => {
  allDue = true;
});
checked.on((ev) => {
  if (isNativeChest(ev.id))
    allDue = true;
});
