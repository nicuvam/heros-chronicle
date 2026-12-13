import { LongshotError } from "longshot";
import longshotLog from "longshot/log";

const warned = new Set<string>();

function described(e: unknown): string {
  return e instanceof Error && !(e instanceof LongshotError) && e.stack ? `${e}\n${e.stack}` : `${e}`;
}

export function debug(line: string) {
  longshotLog.debug(line);
}

export function info(line: string) {
  longshotLog.info(line);
}

export function warn(what: string, e?: unknown) {
  longshotLog.warn(e === undefined ? what : `${what}: ${described(e)}`);
}

export function warnOnce(key: string, what: string, e?: unknown) {
  if (warned.has(key))
    return;
  warned.add(key);
  warn(what, e);
}

export function orIfRefused<T>(run: () => T, refused: (e: LongshotError) => T): T {
  try {
    return run();
  } catch (e) {
    if (!(e instanceof LongshotError))
      throw e;
    return refused(e);
  }
}

export function orWarn<T>(what: string, run: () => T): T | undefined {
  return orIfRefused<T | undefined>(run, (e) => {
    warn(what, e);
    return undefined;
  });
}

export function untilError<T>(what: string, run: (value: T) => void, stop: () => void): (value: T) => void {
  let on = true;
  return (value) => {
    if (!on)
      return;
    try {
      run(value);
    } catch (e) {
      on = false;
      warn(`${what} switched off after an error`, e);
      try {
        stop();
      } catch (left) {
        warn(`${what} not wholly cleared away`, left);
      }
    }
  };
}
