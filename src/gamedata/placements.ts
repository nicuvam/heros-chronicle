import { read } from "longshot/content";
import { cached } from "../cached.ts";
import type { Reference } from "./lines.ts";
import type { Spot } from "./model.ts";

export type Placed = { id: string; map: string; actor: string; at: Spot; params: Readonly<Record<string, unknown>>;
  links: readonly string[] };
type Raw = NonNullable<Awaited<ReturnType<typeof read.placements>>>[number];
type Answer = { map: string; raws: readonly Raw[]; refusal?: unknown };

const NO_LINKS: readonly string[] = Object.freeze([]), NO_PARAMS = Object.freeze({});
const noActors = () => new Set<string>();
const nonePlaced = (): Placed[] => [];

function placed(map: string, p: Raw): Placed {
  const params = p.params && typeof p.params === "object" && !Array.isArray(p.params) &&
    Object.keys(p.params).length ? p.params as Record<string, unknown> : NO_PARAMS;
  return { id: p.id, map, actor: p.actor, at: p.position, links: p.links ?? NO_LINKS, params };
}

function placementsOf(map: string): Promise<Answer> {
  try {
    return read.placements(map).then((raws) => ({ map, raws: raws ?? [] }), (refusal) => ({ map, raws: [], refusal }));
  } catch (refusal) {
    return Promise.resolve({ map, raws: [], refusal });
  }
}

const sortedIds = (ids: readonly string[]) => [...new Set(ids)].sort();

function ranked(sorted: readonly string[], rank: number | null): string | undefined {
  return rank === null ? (sorted.length === 1 ? sorted[0] : undefined) : sorted[rank - 1];
}

export class Placements {
  readonly #actors = new Map<string, Set<string>>();
  readonly #linkers = new Map<string, Set<string>>();
  readonly #maps = new Set<string>();
  readonly #ids = new Set<string>();
  readonly #byId = new Map<string, Placed[]>();
  readonly #byActor = new Map<string, Placed[]>();
  readonly #ranked = new Map<string, string[]>();
  #done = 0;

  wantActor(map: string, actor: string) {
    cached(this.#actors, map, noActors).add(actor);
  }

  wantLinks(map: string, actor: string) {
    this.wantActor(map, actor);
    cached(this.#linkers, map, noActors).add(actor);
  }

  wantMap(map: string) {
    this.#maps.add(map);
  }

  wantId(id: string) {
    this.#ids.add(id);
  }

  get progress(): number {
    const all = new Set([...this.#actors.keys(), ...this.#maps]).size;
    return all ? this.#done / all : 1;
  }

  #take(map: string, raws: readonly Raw[]) {
    const linkers = this.#linkers.get(map) ?? noActors(), actors = this.#actors.get(map) ?? noActors();
    const linked = new Set<string>();
    for (const p of raws)
      if (linkers.has(p.actor))
        p.links?.forEach((id) => linked.add(id));
    for (const raw of raws) {
      if (!actors.has(raw.actor) && !linked.has(raw.id) && !this.#ids.has(raw.id))
        continue;
      const p = placed(map, raw);
      cached(this.#byId, p.id, nonePlaced).push(p);
      cached(this.#byActor, `${map}|${p.actor}`, nonePlaced).push(p);
    }
  }

  async read(refused: (map: string, e: unknown) => void, settled: () => void) {
    for (const map of new Set([...this.#actors.keys(), ...this.#maps])) {
      const answer = await placementsOf(map);
      if (answer.refusal !== undefined)
        refused(map, answer.refusal);
      this.#take(map, answer.raws);
      this.#done++;
      settled();
    }
  }

  ofActor(map: string, actor: string): readonly Placed[] {
    return this.#byActor.get(`${map}|${actor}`) ?? [];
  }

  everywhere(id: string): readonly Placed[] {
    return this.#byId.get(id) ?? [];
  }

  inMap(map: string, id: string): Placed | undefined {
    return this.everywhere(id).find((p) => p.map === map);
  }

  resolve(ref: Reference): Placed | undefined {
    const ids = cached(this.#ranked, `${ref.map}|${ref.actor}`,
      () => sortedIds(this.ofActor(ref.map, ref.actor).map((p) => p.id)));
    const id = ranked(ids, ref.rank);
    return id === undefined ? undefined : this.inMap(ref.map, id);
  }
}
