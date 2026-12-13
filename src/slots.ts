import { isTickSlot, listFor, MAP_OBJECT, PAGES, plainEntry, POINTER, record } from "./data.ts";
import { readView, u64 } from "./game-memory.ts";
import { toHudX, toHudY } from "./hud.ts";
import { chestAt, CHESTS, firstPane, ICONS_HEAD_BYTES, layerList, paneCentre, tickCollect, TICKS,
  type Pool } from "./mapscreen.ts";
import { isDone } from "./status.ts";

export type Slot = { key: string; entry: string; pane: number; x: number; y: number; badge: number | null };
type ShownSlot = { i: number; pane: number };

const PLACE_POOL = MAP_OBJECT.placeIcons, SLOT_PARTS = MAP_OBJECT.slotPart;
const SLOT_BYTES = 0x30, MAX_SLOTS = 256;
export const SLOT_SHOWN = 0x2a, PLACE_ICON_PANE = 0xe00;
const [PRIZE_BADGE_X, PRIZE_BADGE_Y] = POINTER.badge, [PRIZE_BADGE_STEP_X, PRIZE_BADGE_STEP_Y] = POINTER.badgeStep;

function shownSlots(head: DataView, pool: Pool, records: number, placeIcons = false): ShownSlot[] {
  const count = Math.min(head.getUint32(pool.count, true), records), slots = u64(head, pool.slots);
  const slotPointers = count > 0 && count <= MAX_SLOTS && slots ? readView(slots, 8 * count) : null;
  const out: ShownSlot[] = [];
  for (let i = 0; slotPointers && i < count; i++) {
    const slot = u64(slotPointers, 8 * i);
    const sb = slot ? readView(slot, SLOT_BYTES) : null;
    const part = sb && sb.getUint8(SLOT_SHOWN) === 1 ? u64(sb, SLOT_PARTS) : 0;
    if (!part)
      continue;
    const pane = placeIcons ? part + PLACE_ICON_PANE : firstPane(part);
    if (pane)
      out.push({ i, pane });
  }
  return out;
}

function newSlot(key: string, entry: string, pane: number, badge: number | null = null): Slot {
  return { key, entry, pane, x: 0, y: 0, badge };
}

export function slotsAt(icons: number, page: string): Slot[] {
  const out: Slot[] = [];
  const head = readView(icons, ICONS_HEAD_BYTES);
  if (!head)
    return out;
  const entries = listFor(page);
  const pool = shownSlots(head, PLACE_POOL, entries.length, true);
  for (const s of pool)
    if (entries[s.i] && !isTickSlot(page, s.i))
      out.push(newSlot(`${page}|${s.i}`, plainEntry(page, entries[s.i]), s.pane));
  for (const [heart, slot, inRow] of PAGES[page]?.badges ?? []) {
    const s = pool.find((p) => p.i === slot), r = record(heart);
    if (s && r && isDone(r))
      out.push(newSlot(`${page}|${heart}`, heart, s.pane, inRow));
  }
  const chests = layerList(head, CHESTS);
  if (chests)
    for (const s of shownSlots(head, CHESTS.pool, chests.n)) {
      const id = chestAt(chests.view, s.i * CHESTS.size)?.id;
      if (id)
        out.push(newSlot(`${page}|${id}`, id, s.pane));
    }
  const ticks = layerList(head, TICKS), collect = PAGES[page]?.collect ?? [];
  if (ticks)
    for (const s of shownSlots(head, TICKS.pool, ticks.n)) {
      const c = tickCollect(collect, ticks.view, s.i * TICKS.size);
      if (c)
        out.push(newSlot(`${page}|${c[0]}`, c[0], s.pane));
    }
  return out;
}

export function locateSlot(s: Slot): boolean {
  const at = paneCentre(s.pane);
  if (!at)
    return false;
  const dx = s.badge === null ? 0 : PRIZE_BADGE_X + PRIZE_BADGE_STEP_X * s.badge;
  const dy = s.badge === null ? 0 : PRIZE_BADGE_Y + PRIZE_BADGE_STEP_Y * s.badge;
  s.x = toHudX(at.x + dx);
  s.y = toHudY(at.y + dy);
  return true;
}
