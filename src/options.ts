import { profile } from "longshot/storage";
import { debug, orWarn } from "./log.ts";
import { ALL, ALL_OPTIONS, GAME, HIDE_DONE_ROWS, LEFT, MARKS_BOTH, NONE, offOf, OPTION, PRESET_ROWS, PRESETS,
  presetValue, SECTIONS, STILL_TO_WHEN_HIDING, type Changes, type ChoiceId, type OptionId,
  type ToggleId } from "./option-list.ts";
import { signal } from "./signal.ts";

type StoredToggleId = Exclude<ToggleId, "hide_done">;
type StoredId = StoredToggleId | ChoiceId;
type StoredValues = { [K in StoredToggleId]: boolean } & { [K in ChoiceId]: number };

const STORE = "options";
const optionsChanged = signal<ReadonlySet<OptionId>>();

function hideDone(): boolean {
  const vs = HIDE_DONE_ROWS.map((id) => values[id]);
  return !vs.includes(ALL) && !vs.includes(GAME) && vs.includes(LEFT);
}

function hidingDone(hide: boolean, changes: Changes): Changes {
  const out = { ...changes };
  for (const id of HIDE_DONE_ROWS) {
    const v = out[id] ?? values[id];
    if (hide && v === ALL)
      out[id] = LEFT;
    else if (hide && v === GAME)
      out[id] = STILL_TO_WHEN_HIDING.includes(id) ? LEFT : NONE;
    else if (!hide && v === LEFT)
      out[id] = ALL;
  }
  return out;
}

function savedOptions(): Record<string, unknown> {
  const v = orWarn("the options can't be read, the defaults instead", () => profile.get(STORE));
  return v && typeof v === "object" ? v as Record<string, unknown> : {};
}

function load(): StoredValues {
  const kept = savedOptions(), loaded: Record<string, boolean | number> = {};
  for (const o of ALL_OPTIONS) {
    if (o.id === "hide_done")
      continue;
    const v = kept[o.id];
    if ("choices" in o)
      loaded[o.id] = typeof v === "number" && o.values.includes(v) ? v : o.def;
    else
      loaded[o.id] = typeof v === "boolean" ? v : o.def;
  }
  return loaded as StoredValues;
}

const values = load();
const anyValue: Record<StoredId, boolean | number> = values;

export function isOn(id: ToggleId): boolean {
  return id === "hide_done" ? hideDone() : values[id];
}

export function choiceOf(id: ChoiceId): number {
  return values[id];
}

export function modeOf(id: OptionId): number {
  const v = id === "hide_done" ? hideDone() : values[id];
  return typeof v === "boolean" ? (v ? ALL : NONE) : v;
}

export function pinMarksOn(map: number): boolean {
  const marks = choiceOf("pin_marks");
  return marks === MARKS_BOTH || marks === map;
}

function keep() {
  orWarn("the options can't be kept", () => profile.set(STORE, { ...values }));
}

export function setOpts(asked: Changes) {
  const { hide_done: hide, ...rest } = asked;
  const changes = hide === undefined ? rest : hidingDone(hide, rest);
  const moved = new Set<OptionId>();
  for (const [id, v] of Object.entries(changes) as [StoredId, boolean | number][])
    if (Object.hasOwn(OPTION, id) && anyValue[id] !== v) {
      anyValue[id] = v;
      moved.add(id);
    }
  if (!moved.size)
    return;
  debug(`options changed: ${[...moved].map((id) => `${id} ${valueOf(id)}`).join(", ")}`);
  keep();
  optionsChanged.emit(moved);
}

export function sectionOn(id: string): { on: number; all: number } {
  const options = SECTIONS.find((s) => s.id === id)?.options ?? [];
  return { on: options.filter((o) => valueOf(o.id) !== offOf(o.id)).length, all: options.length };
}

export function onOpt(ids: OptionId | readonly OptionId[] | null, listener: () => void) {
  const watched = ids === null ? null : new Set<OptionId>(typeof ids === "string" ? [ids] : ids);
  optionsChanged.on((moved) => {
    if (!watched || [...moved].some((id) => watched.has(id)))
      listener();
  });
}

export function presetNow(): number {
  return PRESETS.findIndex((p) => PRESET_ROWS.every((id) => valueOf(id) === presetValue(p, id)));
}

export function applyPreset(i: number) {
  const p = PRESETS[i];
  if (p)
    setOpts(Object.fromEntries(PRESET_ROWS.map((id) => [id, presetValue(p, id)])));
}

function valueOf(id: OptionId): boolean | number {
  const o = OPTION[id];
  return "choices" in o ? choiceOf(o.id) : isOn(o.id);
}
