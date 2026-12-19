import { flags, state } from "longshot/game";
import { details } from "longshot/progress";
import { start as startWorker } from "longshot/worker";
import { inPlay } from "../paused.ts";
import { catalogueLines } from "../status.ts";
import { asValue, type Built, type CatalogueRow, type FromBuilder, ROW_KINDS, type Stage,
  type ToBuilder } from "./messages.ts";
import type { Line, Page, Row } from "./model.ts";
import { inStepsOf, turnAlone, until } from "./steps.ts";

type Inbound = Exclude<FromBuilder, { progress: unknown }>;

const WORKER = "src/gamedata/build-worker.ts";
const ONE_FLAG = /^bool (\S+) 0(?:\/|$)/;
const FLAGS_A_STEP = 64, FLAGS_MADE = "PlayerStatus.Life";
const STAGE_FRAMES: Record<Stage, number> = { pages: 40, reads: 300, labels: 120, layout: 17, delivery: 20 };
const PERCENT = 100;
const STAGES = Object.keys(STAGE_FRAMES) as Stage[];
const ALL_FRAMES = STAGES.reduce((sum, s) => sum + STAGE_FRAMES[s], 0);
let stage: Stage = STAGES[0], stageShare = 0;

export function buildPercent(): number {
  const before = STAGES.slice(0, STAGES.indexOf(stage)).reduce((sum, s) => sum + STAGE_FRAMES[s], 0);
  return Math.floor((before + STAGE_FRAMES[stage] * Math.min(1, stageShare)) / ALL_FRAMES * PERCENT);
}

function reached(at: Stage, share: number) {
  stage = at;
  stageShare = share;
}

async function catalogueRows(): Promise<CatalogueRow[]> {
  const lines = await catalogueLines;
  await turnAlone();
  const tests = await details();
  await turnAlone();
  return lines.flatMap((line, i) => {
    if (!Object.hasOwn(ROW_KINDS, line.kind))
      return [];
    const heartFlag = line.kind === "heart" ? ONE_FLAG.exec(tests[i]?.test ?? "")?.[1] : undefined;
    return [{ id: line.id, kind: line.kind, placements: line.placements, ...(heartFlag ? { heartFlag } : {}) }];
  });
}

async function existing(names: readonly string[]): Promise<boolean[]> {
  await until(() => flags.exists(FLAGS_MADE) || inPlay(state().mode));
  const found: boolean[] = [];
  await inStepsOf(names.length, (i) => found.push(flags.exists(names[i])), FLAGS_A_STEP);
  return found;
}

export class GameRead {
  readonly #worker = startWorker(WORKER);
  readonly #inbox: Inbound[] = [];
  #failed: Error | null = null;

  constructor() {
    reached(STAGES[0], 0);
    this.#worker.message.on((m) => {
      const message = m as FromBuilder;
      if ("progress" in message)
        reached(...message.progress);
      else
        this.#inbox.push(message);
    });
    this.#worker.error.on((e) => {
      this.#failed = new Error(`the map data builder ${e.stopped ? "stopped" : "failed"}: ${e.message}`);
    });
  }

  #post(message: ToBuilder) {
    if (this.#failed)
      throw this.#failed;
    this.#worker.post(asValue(message));
  }

  async #next(): Promise<Inbound> {
    await until(() => this.#inbox.length > 0 || this.#failed !== null);
    if (this.#failed)
      throw this.#failed;
    return this.#inbox.shift() as Inbound;
  }

  async read(): Promise<Built> {
    try {
      return await this.#delivered();
    } finally {
      this.#failed ??= new Error("the map data read has ended");
      this.#worker.terminate();
    }
  }

  async #delivered(): Promise<Built> {
    this.#post({ build: await catalogueRows() });
    const rows: Row[] = [], lines: [string, Line][] = [], pages: [string, Page][] = [];
    for (let message = await this.#next(); ; message = await this.#next()) {
      if ("failed" in message)
        throw new Error(`the map data builder failed: ${message.failed}`);
      if ("done" in message) {
        reached("delivery", 1);
        return { model: { rows, lines: Object.fromEntries(lines), pages: Object.fromEntries(pages) },
          complete: message.complete };
      }
      if ("askFlags" in message) {
        this.#post({ flags: await existing(message.askFlags) });
        continue;
      }
      if ("rows" in message)
        rows.push(...message.rows);
      else if ("lines" in message)
        lines.push(...message.lines);
      else if ("pages" in message)
        pages.push(...message.pages);
      this.#post({ go: true });
    }
  }
}
