import { state } from "longshot/game";
import { t } from "longshot/i18n";
import { cached } from "./cached.ts";
import { NEED_ITEMS, NEED_MACROS, NEED_NUMBERS, onlyOtherAge, type Need, type Rec } from "./data.ts";
import { flagValue } from "./status.ts";

type Node =
  | { t: "and" | "or"; of: Node[] }
  | { t: "name"; name: string }
  | { t: "least"; name: string; n: number }
  | { t: "age"; age: "child" | "adult" }
  | { t: "const"; v: boolean };
const MAYBE = null;
type Truth = boolean | typeof MAYBE;

const DAY_STARTS_AT = 6, NIGHT_STARTS_AT = 18;

function parse(src: string): Node {
  const toks = src.match(/\(|\)|>=|\w+/g) ?? [];
  let i = 0;
  const list = (word: "and" | "or", next: () => Node): Node => {
    const of = [next()];
    while (toks[i] === word) {
      i++;
      of.push(next());
    }
    return of.length === 1 ? of[0] : { t: word, of };
  };
  const or = (): Node => list("or", and);
  const and = (): Node => list("and", atom);
  function atom(): Node {
    const tok = toks[i++];
    if (tok === "(") {
      const n = or();
      i++;
      return n;
    }
    if (tok === "child" || tok === "adult")
      return { t: "age", age: tok };
    if (tok === "true" || tok === "false")
      return { t: "const", v: tok === "true" };
    if (toks[i] === ">=") {
      i++;
      return { t: "least", name: tok, n: Number(toks[i++]) };
    }
    return { t: "name", name: tok };
  }
  return or();
}

const parsed = new Map<string, Node>();
function node(src: string): Node {
  return cached(parsed, src, parse);
}

function have(d: Need): Truth {
  if (d.any)
    return any(d.any.map(have));
  if (d.sum)
    return atLeast(d.sum, d.gte ?? 1);
  if (!d.name || d.in || d.key)
    return MAYBE;
  const v = flagValue(d.name);
  return v === MAYBE ? MAYBE : v !== 0;
}

function atLeast(names: string[], least: number): Truth {
  let sum = 0;
  for (const name of names) {
    const v = flagValue(name);
    if (v === MAYBE)
      return MAYBE;
    sum += v;
  }
  return sum >= least;
}

const all = (vs: Truth[]): Truth => vs.includes(false) ? false : vs.includes(MAYBE) ? MAYBE : true;
const any = (vs: Truth[]): Truth => vs.includes(true) ? true : vs.includes(MAYBE) ? MAYBE : false;

function truth(n: Node): Truth {
  switch (n.t) {
    case "and": return all(n.of.map(truth));
    case "or": return any(n.of.map(truth));
    case "const": return n.v;
    case "age": return state().age === null ? MAYBE : state().age === n.age;
    case "least": {
      const d = NEED_NUMBERS[n.name];
      const v = d?.name ? flagValue(d.name) : MAYBE;
      return v === MAYBE ? MAYBE : v >= n.n;
    }
    case "name":
      if (Object.hasOwn(NEED_MACROS, n.name))
        return truth(node(NEED_MACROS[n.name]));
      return Object.hasOwn(NEED_ITEMS, n.name) ? have(NEED_ITEMS[n.name]) : MAYBE;
  }
}

const ageBlocked = (n: Node): boolean =>
  n.t === "age" ? truth(n) === false : n.t === "and" ? n.of.some(ageBlocked) : false;

function lacks(n: Node): string[] {
  if (truth(n) !== false)
    return [];
  switch (n.t) {
    case "and": return n.of.flatMap(lacks);
    case "or": {
      const ways = n.of.filter((w) => !ageBlocked(w)).map((w) => lacks(w).join(", ")).filter(Boolean);
      return ways.length ? [ways.join(t("map.or"))] : [];
    }
    case "least": return [t(`rules.${n.name}`, { n: `${n.n}` })];
    case "name": {
      const body = NEED_MACROS[n.name] ? node(NEED_MACROS[n.name]) : null;
      return body && body.t !== "or" ? lacks(body) : [t(`rules.${n.name}`)];
    }
    default: return [];
  }
}

function isDaytime(hours: number | null): boolean {
  return typeof hours === "number" && hours >= DAY_STARTS_AT && hours < NIGHT_STARTS_AT;
}

export type Block = { age?: number; night?: boolean; needs?: string };

export function blocked(r: Rec | undefined): Block | null {
  if (!r)
    return null;
  const b: Block = {};
  const age = state().age;
  if (r.kind !== "place" && onlyOtherAge(r, age))
    b.age = r.age;
  if (r.night && isDaytime(state().timeOfDay))
    b.night = true;
  if (r.needs) {
    const missing = lacks(node(r.needs));
    if (missing.length)
      b.needs = missing.join(", ");
  }
  return b.age || b.night || b.needs ? b : null;
}
