import { read } from "longshot/content";
import { now } from "longshot/time";
import { useData } from "../data.ts";
import { aloneInAFrame } from "../frames.ts";
import { debug, warn } from "../log.ts";
import { GameRead } from "./build.ts";
import { cachedCopy, forgetStored, type NotStored, store } from "./cache.ts";
import { turnAlone } from "./steps.ts";

type DataSource =
  | { from: "saved" }
  | { from: "game"; why: NotStored | "asked"; state: "reading" | "whole" | "partial" | "failed"; tookMs: number;
    error: string };

let source: DataSource = { from: "saved" };
let storing = false;

export const readingNow = () => source.from === "game" && source.state === "reading";
export const busyReading = () => readingNow() || storing;
export const dataSource = () => source;

type GameState = Extract<DataSource, { from: "game" }>["state"];

async function readGame(reads: string, finished: (state: GameState) => void) {
  const { model, complete } = await new GameRead().read();
  await turnAlone();
  useData(model);
  finished(complete ? "whole" : "partial");
  if (complete) {
    storing = true;
    try {
      await store(model, reads);
    } finally {
      storing = false;
    }
  } else
    debug("the map data read lacks what the game did not give (said above): used, not kept");
}

function readFromGame(reads: string, why: NotStored | "asked") {
  const began = now();
  const at = (state: GameState, error = ""): DataSource => ({ from: "game", why, state, tookMs: now() - began, error });
  source = at("reading");
  readGame(reads, (state) => {
    source = at(state);
  }).catch((e) => {
    source = at("failed", `${e instanceof Error ? e.message : e}`.split("\n")[0]);
    warn("reading the game's map data stopped after an error", e);
  });
}

export function startGameData() {
  const reads = read.version(), kept = cachedCopy(reads);
  if (typeof kept !== "string") {
    useData(kept);
    return;
  }
  aloneInAFrame(() => readFromGame(reads, kept));
}

export function readAgain() {
  if (busyReading())
    return;
  forgetStored();
  readFromGame(read.version(), "asked");
}
