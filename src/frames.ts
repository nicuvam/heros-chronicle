import type { Frame } from "longshot";
import { frame } from "longshot/game";
import { untilError } from "./log.ts";

type OnFrame = (f: Frame) => void;
const users: OnFrame[] = [];

export function everyFrameUntilError(what: string, onFrame: OnFrame, stop: () => void = () => {}) {
  users.push(untilError(what, onFrame, stop));
}

frame.on((f) => {
  for (const user of users)
    user(f);
});
