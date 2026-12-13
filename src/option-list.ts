import { NAVI_VOICE } from "./data.ts";

export const ALL = 0, LEFT = 1, NONE = 2, GAME = 3;
const HINTS_OFF = 0;
export const HINTS_NEAR = 1, HINTS_ARRIVE = 2, HINTS_BOTH = 3;
export const MINI_SAME = 0, MINI_LEFT = 1, MINI_PINNED = 2, MINI_OFF = 3, MINI_GAME = 4;
export const MARKS_BOTH = 0, MARKS_MAP = 1, MARKS_MINI = 2;
const MARKS_OFF = 3;

export type ToggleId = "warps" | "cows" | "gossips" | "totals" | "hints" | "mouse" | "pins_hud" | "pins_marker" |
  "pins_auto" | "pins_many" | "hide_done" | "this_age";
export type ChoiceId = "skulls" | "hearts" | "containers" | "poes" | "beans" | "thoughts" | "silvers" | "chests" |
  "grottos" | "bosses" | "tablets" | "songs" | "fairies" | "shops" | "minigames" | "others" | "gifts" | "scrubs" |
  "minimap" | "navi_near" | "navi_arrive" | "pin_hints" | "pin_marks";
export type OptionId = ToggleId | ChoiceId;
export type ToggleOption = { id: ToggleId; def: boolean };
export type ChoiceOption = { id: ChoiceId; choices: string; values: number[]; def: number; off: number };
export type Option = ToggleOption | ChoiceOption;
export type Changes = Partial<{ [K in ToggleId]: boolean } & { [K in ChoiceId]: number }>;

const WITH_GAME_VALUES = [NONE, GAME, LEFT, ALL];
const PLAIN_VALUES = [NONE, LEFT, ALL];
const toggle = (id: ToggleId, def = true): ToggleOption => ({ id, def });
const choice = (id: ChoiceId, choices: string, values = PLAIN_VALUES, def = ALL, off = NONE): ChoiceOption =>
  ({ id, choices, values, def, off });
const NAVI_SILENT = 0;
const naviValue = (keyIndex: number) => keyIndex + 1;
const NAVI_VALUES = [NAVI_SILENT, ...NAVI_VOICE.keys.map((_, i) => naviValue(i))];
export const naviKey = (value: number): string | undefined => NAVI_VOICE.keys[value - 1];

export const SECTIONS: { id: string; options: Option[] }[] = [
  { id: "collectibles", options: [
    choice("skulls", "collect", WITH_GAME_VALUES), choice("hearts", "collect", WITH_GAME_VALUES),
    choice("containers", "collect"), choice("poes", "defeat"), choice("beans", "plant"), choice("thoughts", "read"),
    choice("silvers", "collect")] },
  { id: "treasure", options: [choice("chests", "open", WITH_GAME_VALUES), choice("grottos", "clear"),
    choice("bosses", "defeat", WITH_GAME_VALUES), choice("tablets", "tablets", [NONE, GAME, ALL])] },
  { id: "places", options: [
    choice("songs", "learn"), choice("fairies", "prizes", WITH_GAME_VALUES),
    choice("shops", "prizes", WITH_GAME_VALUES), choice("minigames", "prizes", WITH_GAME_VALUES),
    choice("others", "prizes", WITH_GAME_VALUES), toggle("warps")] },
  { id: "people", options: [choice("gifts", "get"), choice("scrubs", "buy"), toggle("cows"), toggle("gossips")] },
  { id: "map", options: [
    choice("minimap", "minimap", [MINI_SAME, MINI_GAME, MINI_LEFT, MINI_PINNED, MINI_OFF], MINI_SAME, MINI_OFF),
    toggle("totals"), toggle("hints"), toggle("mouse")] },
  { id: "pins", options: [
    choice("navi_near", "navi", NAVI_VALUES, naviValue(0), NAVI_SILENT),
    choice("navi_arrive", "navi", NAVI_VALUES, naviValue(NAVI_VOICE.keys.indexOf("Happy_00")), NAVI_SILENT),
    choice("pin_hints", "pinhints", [HINTS_OFF, HINTS_NEAR, HINTS_ARRIVE, HINTS_BOTH], HINTS_OFF, HINTS_OFF),
    choice("pin_marks", "marks", [MARKS_BOTH, MARKS_MAP, MARKS_MINI, MARKS_OFF], MARKS_BOTH, MARKS_OFF),
    toggle("pins_hud"), toggle("pins_marker"), toggle("pins_auto"), toggle("pins_many")] },
];
const HELPER_SECTIONS = new Set(["map", "pins"]);
export const HIDE_DONE = toggle("hide_done", false);
export const THIS_AGE = toggle("this_age", false);
export const ALL_OPTIONS = [HIDE_DONE, THIS_AGE, ...SECTIONS.flatMap((s) => s.options)];
export const OPTION = Object.fromEntries(ALL_OPTIONS.map((o) => [o.id, o])) as Record<OptionId, Option>;
const ICON_OPTIONS = SECTIONS.filter((s) => !HELPER_SECTIONS.has(s.id)).flatMap((s) => s.options);
const PLACE_KINDS: OptionId[] = ["fairies", "shops", "minigames", "others"];
export const HIDE_DONE_ROWS = ICON_OPTIONS.flatMap((o) =>
  ("choices" in o && o.values.includes(LEFT) && !PLACE_KINDS.includes(o.id) ? [o.id] : []));
export const STILL_TO_WHEN_HIDING: OptionId[] = ["chests", "bosses"];

export const PRESET_ROWS: OptionId[] = [...ICON_OPTIONS.map((o) => o.id), "minimap", "totals"];
const MAPS_GAME = { minimap: MINI_GAME, totals: false }, MAPS_MOD = { minimap: MINI_SAME, totals: true };

export const PRESETS: { id: string; values: Changes }[] = [
  { id: "vanilla", values: { skulls: GAME, hearts: GAME, chests: GAME, bosses: GAME, tablets: GAME, fairies: GAME,
    shops: GAME, minigames: GAME, others: GAME, ...MAPS_GAME } },
  { id: "collectibles", values: { skulls: LEFT, hearts: LEFT, containers: LEFT, bosses: GAME, tablets: GAME,
    fairies: GAME, shops: GAME, minigames: GAME, others: GAME, ...MAPS_MOD } },
  { id: "everything", values: Object.fromEntries(PRESET_ROWS.map((id) => [id, OPTION[id].def])) },
  { id: "helper", values: { skulls: LEFT, hearts: LEFT, containers: LEFT, chests: LEFT, grottos: LEFT, songs: LEFT,
    poes: LEFT, beans: LEFT, gifts: LEFT, scrubs: LEFT, bosses: LEFT, tablets: GAME, fairies: LEFT, shops: LEFT,
    minigames: LEFT, others: LEFT, ...MAPS_MOD } },
];

export function offOf(id: OptionId): boolean | number {
  const o = OPTION[id];
  return "choices" in o ? o.off : false;
}

export const presetValue = (p: typeof PRESETS[number], id: OptionId) => p.values[id] ?? offOf(id);
