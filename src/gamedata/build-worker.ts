import { limits, parent } from "longshot/worker";
import { described } from "../log.ts";
import { built, delivered } from "./builder.ts";
import { asValue, type CatalogueRow, type FromBuilder, type Stage, type ToBuilder } from "./messages.ts";

const ROOM_FOR_QUESTION_AND_END = 2;
let answered: ((reply: ToBuilder) => void) | null = null;
let building = false;
let unanswered = 0;

function post(message: FromBuilder) {
  parent.post(asValue(message));
  unanswered++;
}

function ask(question: FromBuilder): Promise<ToBuilder> {
  return new Promise((go) => {
    answered = go;
    post(question);
  });
}

async function build(catalogue: CatalogueRow[]): Promise<FromBuilder> {
  try {
    const progress = (stage: Stage, share: number) => {
      if (unanswered < limits.queue - ROOM_FOR_QUESTION_AND_END)
        post({ progress: [stage, share] });
    };
    return await delivered(await built(catalogue, ask, progress), ask, progress);
  } catch (e) {
    return { failed: described(e) };
  }
}

parent.message.on((m) => {
  unanswered = 0;
  const message = m as ToBuilder;
  if ("build" in message) {
    if (building)
      throw new Error("the map data builder was asked to build twice");
    building = true;
    build(message.build).then(post).catch((e) => post({ failed: described(e) }));
    return;
  }
  const reply = answered;
  answered = null;
  reply?.(message);
});
