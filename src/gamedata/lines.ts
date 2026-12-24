import type { KindName, Test } from "./model.ts";

type OwnKind = KindName | "prize";
export type OwnLine = { id: string; kind: OwnKind; test: string; needs: string };

const COLUMNS = 9, ID = 0, KIND = 4, TEST = 6, NEEDS = 7;
const OWN_KINDS: ReadonlySet<string> = new Set(["silver", "grotto", "gossip", "thought", "scrub", "song", "cow",
  "warp", "gift", "place", "poe", "prize"]);
const REFERENCE = /@([A-Za-z0-9_]+):([A-Za-z0-9_]+)(?::([1-9][0-9]*))?/g;

export type Reference = { map: string; actor: string; rank: number | null };

export function ownLines(tsv: string): OwnLine[] {
  return tsv.split("\n").flatMap((raw, i) => {
    if (!raw || raw.startsWith("#"))
      return [];
    const cells = raw.split("\t");
    if (cells.length !== COLUMNS || !OWN_KINDS.has(cells[KIND]))
      throw new Error(`lines.tsv line ${i + 1}: not a line of ours (${raw.slice(0, 60)})`);
    return [{ id: cells[ID], kind: cells[KIND] as OwnKind, test: cells[TEST], needs: cells[NEEDS] }];
  });
}

export function references(text: string): Reference[] {
  return [...text.matchAll(REFERENCE)].map((m) => ({ map: m[1], actor: m[2], rank: m[3] ? Number(m[3]) : null }));
}

export function withReferences(text: string, resolved: (ref: Reference, word: string) => string): string {
  return text.replace(/(\w+) (@[^\s/,;|]+)/g, (whole, word: string, ref: string) => {
    const [found] = references(ref);
    return found ? `${word} ${resolved(found, word)}` : whole;
  });
}

function fail(text: string, why: string): never {
  throw new Error(`the test "${text}" ${why}`);
}

function flagOf(words: string[], at: number, text: string): string {
  return words[at] ?? fail(text, "names no flag");
}

function numberOf(word: string | undefined, text: string): number {
  const n = Number(word);
  return word !== undefined && Number.isFinite(n) ? n : fail(text, `has ${word ?? "nothing"} for a number`);
}

function simple(text: string): Test {
  const words = text.trim().split(/\s+/);
  switch (words[0]) {
    case "bool":
      return { bool: flagOf(words, 1, text), d: numberOf(words[2], text) };
    case "min":
      return { min: flagOf(words, 1, text), d: numberOf(words[2], text), n: numberOf(words[3], text) };
    case "enum":
    case "oneof":
      return { step: flagOf(words, 1, text), d: words[2], of: words.slice(3) };
    case "key":
    case "at":
    case "line":
    case "exp":
      return { [words[0]]: flagOf(words, 1, text) } as Test;
    case "poe":
      return { poe: numberOf(words[1], text) };
    case "not":
      return { not: simple(words.slice(1).join(" ")) };
    default:
      return fail(text, "is no test this mod reads");
  }
}

function alternative(text: string): Test {
  const counted = /^count (\d+) (.+)$/.exec(text.trim());
  if (!counted)
    return simple(text);
  const of = counted[2].split(",").map(simple);
  return { count: numberOf(counted[1], text), of };
}

const either = (tests: Test[]): Test => (tests.length === 1 ? tests[0] : { any: tests });
const every = (tests: Test[]): Test => (tests.length === 1 ? tests[0] : { all: tests });

export function parseTest(text: string): Test | undefined {
  if (!text)
    return undefined;
  const negated = /^not (.+)$/.exec(text);
  if (negated)
    return { not: parseTest(negated[1]) ?? fail(text, "negates nothing") };
  return either(text.split("/").map(alternative));
}

export function parseNeeds(text: string): Test | undefined {
  return text ? either(text.split("|").map((path) => every(path.split(";").map((req) =>
    either(req.split("/").map(simple)))))) : undefined;
}

export function prizesOf(test: Test | undefined): string[] {
  if (!test)
    return [];
  if ("count" in test)
    return test.of.flatMap((t) => ("line" in t ? [t.line] : []));
  if ("line" in test)
    return [test.line];
  if ("any" in test)
    return test.any.flatMap(prizesOf);
  return [];
}
