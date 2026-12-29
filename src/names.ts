import { read } from "longshot/content";
import { langs } from "longshot/i18n";
import { LINES, PAGES, ROWS, whenData, type Row, type Test } from "./data.ts";
import { aloneInAFrame } from "./frames.ts";
import type { Stock } from "./data.ts";
import { inStepsOf } from "./gamedata/steps.ts";
import { GAME, PRIZE_LOOKS } from "./gamedata/tables.ts";
import { mapLanguage } from "./language.ts";
import { warnOnce, whenRefused } from "./log.ts";
import { itemGot } from "./need-keys.ts";
import { catalogueLines } from "./status.ts";

type Reader = (actor: string, language: string) => Promise<string | null>;
const READS_AT_ONCE = 16, LINES_A_STEP = 8, GOT_IN_CATALOGUE = /^bool IsGet\.(\w+)/;
const names = new Map<string, string>();
const catalogueItems = new Set<string | undefined>();
let readers = new Map<string, Reader>();
let namesLanguage = "";
let namesChanged = 0;
let reading = false;
let readsStarted = 0;

const ownLanguages = langs();

function gameLanguage() {
  const now = mapLanguage();
  return [now, now.split("-")[0]].find((code) => ownLanguages.includes(code)) ?? "en";
}

const itemName: Reader = async (actor, language) => (await read.item(actor, { language }))?.name ?? null;

const personText = (actor: string, language: string) => read.text(GAME.npc, `${actor}${GAME.nameSuffix}`,
  { language });

const personName: Reader = async (actor, language) => {
  const alias = (await read.item(actor, { language }))?.alias;
  return (alias ? await personText(alias, language) : null) ?? personText(actor, language);
};

const AREA = "map:";
const areaName: Reader = async (key, language) => read.mapName(key.slice(AREA.length), { language });

function wantItem(actor: string | undefined) {
  if (actor)
    readers.set(actor, itemName);
}

function wantItemsOf(needs: Test | undefined) {
  if (!needs)
    return;
  if ("any" in needs)
    needs.any.forEach(wantItemsOf);
  else if ("all" in needs)
    needs.all.forEach(wantItemsOf);
  else
    wantItem(itemGot(needs));
}

function wantStock(stock: readonly Stock[] | undefined) {
  for (const s of stock ?? []) {
    wantItem(s.item);
    wantItem(s.or?.item);
  }
}

function wantNamesOf(r: Row) {
  wantItem(r.drop);
  wantItem(r.instead?.has);
  wantItem(r.instead?.item);
  wantStock(r.stock);
  wantStock(r.bottle?.stock);
  wantItemsOf(LINES[r.id]?.needs);
  for (const prize of r.prizes ?? [])
    wantItem(PRIZE_LOOKS[prize]?.item);
  for (const kind in r.counts)
    if (kind.startsWith(GAME.rupee))
      wantItem(kind);
  for (const v of r.shop ?? [])
    for (const it of v.items)
      wantItem(it.item);
  if (r.who)
    readers.set(r.who, personName);
}

const unread = whenRefused((e) => warnOnce("names", "the game's names can't be read, the mod's own words instead", e));

async function readAll(language: string) {
  const run = ++readsStarted, current = () => run === readsStarted;
  names.clear();
  namesChanged++;
  namesLanguage = language;
  const all = [...readers];
  reading = true;
  try {
    for (let i = 0; i < all.length && current(); i += READS_AT_ONCE)
      await Promise.all(all.slice(i, i + READS_AT_ONCE).map(([actor, nameOf]) =>
        nameOf(actor, language).then((v) => {
          if (current()) {
            names.set(actor, v ?? "");
            namesChanged++;
          }
        }, unread)));
  } finally {
    if (current())
      reading = false;
  }
}

export function gameName(actor: string): string | undefined {
  if (!readers.has(actor))
    return undefined;
  if (gameLanguage() !== namesLanguage)
    readAll(gameLanguage());
  return names.get(actor) ?? "";
}

export const areaNameOf = (page: string): string => gameName(`${AREA}${page}`) ?? "";

export function namesRead(most: number):
  { reading: boolean; read: number; all: number; unnamed: string[]; nameless: string[] } {
  const unnamed: string[] = [], nameless: string[] = [];
  for (const actor of readers.keys()) {
    const name = names.get(actor);
    if (name === undefined && unnamed.length < most)
      unnamed.push(actor);
    else if (name === "" && nameless.length < most)
      nameless.push(actor);
  }
  return { reading, read: names.size, all: readers.size, unnamed, nameless };
}

export function namesVersion(): number {
  return namesChanged;
}

const readNames = () => aloneInAFrame(() => {
  readers = new Map();
  catalogueItems.forEach(wantItem);
  for (const r of ROWS)
    wantNamesOf(r);
  for (const page of Object.keys(PAGES))
    readers.set(`${AREA}${page}`, areaName);
  readAll(gameLanguage());
});

catalogueLines.then((lines) => inStepsOf(lines.length, (i) => {
  for (const test of lines[i].needs.flat(2))
    catalogueItems.add(GOT_IN_CATALOGUE.exec(test)?.[1]);
}, LINES_A_STEP), () => {}).then(() => whenData(readNames));
