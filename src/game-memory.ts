import { LimitError, LongshotError } from "longshot";
import memory from "longshot/memory";

export function readView(address: number, length: number): DataView | null {
  try {
    return new DataView(memory.read(address, length));
  } catch (e) {
    if (e instanceof LongshotError)
      return null;
    throw e;
  }
}

export const u64 = (v: DataView, offset: number) => Number(v.getBigUint64(offset, true));

export function pointerAt(address: number): number {
  const v = readView(address, 8);
  return v ? u64(v, 0) : 0;
}

export function writeGame(address: number, bytes: Uint8Array): boolean {
  try {
    memory.write(address, bytes);
    return true;
  } catch (e) {
    if (e instanceof LimitError)
      return false;
    throw e;
  }
}
