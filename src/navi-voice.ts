import { after } from "longshot/time";
import { NAVI_VOICE } from "./data.ts";
import { writeGame } from "./game-memory.ts";
import { orIfRefused, warnOnce } from "./log.ts";
import { naviKey } from "./option-list.ts";
import { choiceOf } from "./options.ts";

const NAVI_REQUEST_LIFETIME_S = 0.5;
let asked = 0;

function request(key: string): Uint8Array {
  const block = new Uint8Array(NAVI_VOICE.request + 1);
  new DataView(block.buffer).setUint32(NAVI_VOICE.cell, NAVI_VOICE.block + NAVI_VOICE.key, true);
  for (let i = 0; i < key.length; i++)
    block[NAVI_VOICE.key + i] = key.charCodeAt(i);
  block[NAVI_VOICE.request] = 1;
  return block;
}

function dropUntaken(mine: number) {
  if (mine === asked)
    writeGame(NAVI_VOICE.block + NAVI_VOICE.request, new Uint8Array(1));
}

export function naviSay(call: "navi_near" | "navi_arrive"): boolean {
  const key = naviKey(choiceOf(call));
  if (!key)
    return false;
  const mine = ++asked;
  orIfRefused(() => {
    if (writeGame(NAVI_VOICE.block, request(key)))
      after(NAVI_REQUEST_LIFETIME_S, () => dropUntaken(mine));
  }, (e) => warnOnce("navi", `Navi can't be asked for ${key}`, e));
  return true;
}
