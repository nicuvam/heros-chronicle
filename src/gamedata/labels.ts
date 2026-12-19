import { read } from "longshot/content";
import { cached } from "../cached.ts";
import { GAME } from "./tables.ts";

type Item = Awaited<ReturnType<typeof read.item>>;
type Queue = { most: number; running: number; waiting: (() => void)[] };
type Refused = (what: string) => (e: unknown) => void;

const TEXTS_AT_ONCE = 4, ITEMS_AT_ONCE = 4;

async function inTurn<T>(queue: Queue, run: () => Promise<T>): Promise<T> {
  if (queue.running >= queue.most)
    await new Promise<void>((go) => queue.waiting.push(go));
  queue.running++;
  try {
    return await run();
  } finally {
    queue.running--;
    queue.waiting.shift()?.();
  }
}

export class Labels {
  readonly #items = new Map<string, Promise<Item>>();
  readonly #labels = new Map<string, Promise<boolean>>();
  readonly #texts: Queue = { most: TEXTS_AT_ONCE, running: 0, waiting: [] };
  readonly #itemReads: Queue = { most: ITEMS_AT_ONCE, running: 0, waiting: [] };

  constructor(readonly refused: Refused) {}

  #or<T>(what: string, otherwise: T): (e: unknown) => T {
    const report = this.refused(what);
    return (e) => {
      report(e);
      return otherwise;
    };
  }

  #item(actor: string): Promise<Item> {
    return cached(this.#items, actor, () => inTurn(this.#itemReads, () => read.item(actor))
      .catch(this.#or(`the item ${actor}`, null)));
  }

  #hasLabel(file: string, label: string): Promise<boolean> {
    return cached(this.#labels, `${file}|${label}`, () => inTurn(this.#texts, () => read.text(file, label))
      .then((v) => v !== null, this.#or(`the game's text ${label}`, false)));
  }

  async picture(item: string): Promise<string | undefined> {
    const own = item ? await this.#item(item) : null;
    if (!own)
      return undefined;
    if (own.icon)
      return own.icon;
    for (const b of own.bundle)
      if ((await this.#item(b))?.icon === b)
        return b;
    return undefined;
  }

  async #firstNamed(candidates: readonly string[]): Promise<string | undefined> {
    for (const c of candidates)
      if (await this.#hasLabel(GAME.pouch, `${c}${GAME.nameSuffix}`))
        return c;
    return undefined;
  }

  async wareName(item: string): Promise<string | undefined> {
    const own = await this.#firstNamed([item]);
    if (own)
      return own;
    const pack = await this.#item(item);
    return this.#firstNamed(pack ? [...(pack.alias === null ? [] : [pack.alias]), ...pack.bundle] : []);
  }
}
