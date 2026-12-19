import type { GameMode } from "longshot";
import { paused, state } from "longshot/game";

let isPaused = state().mode === "paused";

paused.on((e) => {
  isPaused = e.game;
});

export function gamePaused(): boolean {
  return isPaused;
}

export function inPlay(mode: GameMode): boolean {
  return mode === "play" || mode === "paused";
}
