import { cached } from "../cached.ts";

export type BymlValue = null | boolean | number | bigint | string | BymlValue[] | { [key: string]: BymlValue };

const MAGIC = "YB";
const KEYS_AT = 4, STRINGS_AT = 8, ROOT_AT = 12;
const HEAD = 4, SLOT = 4, DICT_ENTRY = 8, COUNT_SHIFT = 8, KEY_BITS = 0xffffff, TYPE_SHIFT = 24;
const STRING = 0xa0, ARRAY = 0xc0, DICT = 0xc1, BOOL = 0xd0, INT = 0xd1, FLOAT = 0xd2, UINT = 0xd3, INT64 = 0xd4,
  UINT64 = 0xd5, DOUBLE = 0xd6, NULL = 0xff;
const PROTOTYPE_KEY = "__proto__";
const ASCII_END = 0x80, REPLACEMENT = 0xfffd, CONTINUATION_LOW = 0x80, CONTINUATION_HIGH = 0xbf;
const hex = (n: number) => `0x${n.toString(16)}`;

function continuations(lead: number): number {
  return lead >= 0xf0 && lead <= 0xf4 ? 3 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xc2 && lead <= 0xdf ? 1 : 0;
}

function utf8(bytes: Uint8Array, start: number, end: number): string {
  const points: number[] = [];
  for (let i = start; i < end;) {
    const lead = bytes[i++];
    let left = continuations(lead);
    if (lead < ASCII_END || !left) {
      points.push(lead < ASCII_END ? lead : REPLACEMENT);
      continue;
    }
    let point = lead & (0x7f >> (left + 1));
    let low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : CONTINUATION_LOW;
    let high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : CONTINUATION_HIGH;
    for (; left > 0 && i < end && bytes[i] >= low && bytes[i] <= high; left--, i++) {
      point = (point << 6) | (bytes[i] & 0x3f);
      low = CONTINUATION_LOW;
      high = CONTINUATION_HIGH;
    }
    points.push(left ? REPLACEMENT : point);
  }
  return String.fromCodePoint(...points);
}

export class Byml {
  readonly #bytes: Uint8Array;
  readonly #view: DataView;
  readonly #keys: string[];
  readonly #stringsAt: number;
  readonly #stringCount: number;
  readonly #strings = new Map<number, string>();
  readonly #string = (i: number) => {
    if (i >= this.#stringCount)
      throw new Error(`BYML string ${i} is not in the file's string table`);
    return this.#tableString(this.#stringsAt, i);
  };
  readonly #rootAt: number;

  constructor(data: ArrayBuffer) {
    this.#bytes = new Uint8Array(data);
    this.#view = new DataView(data);
    if (data.byteLength < ROOT_AT + SLOT || String.fromCharCode(this.#bytes[0], this.#bytes[1]) !== MAGIC)
      throw new Error("not a little-endian BYML file");
    const keysAt = this.#u32(KEYS_AT);
    this.#keys = Array.from({ length: keysAt ? this.#count(keysAt) : 0 }, (_, i) => this.#tableString(keysAt, i));
    this.#stringsAt = this.#u32(STRINGS_AT);
    this.#stringCount = this.#stringsAt ? this.#count(this.#stringsAt) : 0;
    this.#rootAt = this.#u32(ROOT_AT);
  }

  value(): BymlValue {
    return this.#rootAt ? this.#node(this.#rootAt) : null;
  }

  keys(): string[] {
    const n = this.#rootCount(), out = new Array<string>(n);
    for (let i = 0; i < n; i++)
      out[i] = this.#key(this.#u32(this.#rootAt + HEAD + DICT_ENTRY * i));
    return out;
  }

  get(key: string): BymlValue | undefined {
    for (let i = 0, n = this.#rootCount(); i < n; i++) {
      const entry = this.#rootAt + HEAD + DICT_ENTRY * i, word = this.#u32(entry);
      if (this.#key(word) === key)
        return this.#slot(word >>> TYPE_SHIFT, entry + SLOT);
    }
    return undefined;
  }

  #rootCount(): number {
    if (!this.#rootAt || this.#bytes[this.#rootAt] !== DICT)
      throw new Error("the BYML file's root is not a dictionary");
    return this.#count(this.#rootAt);
  }

  #u32(at: number): number {
    return this.#view.getUint32(at, true);
  }

  #count(at: number): number {
    return this.#u32(at) >>> COUNT_SHIFT;
  }

  #key(entryWord: number): string {
    const index = entryWord & KEY_BITS, key = this.#keys[index];
    if (key === undefined)
      throw new Error(`BYML key ${index} is not in the file's key table`);
    return key;
  }

  #tableString(tableAt: number, i: number): string {
    const start = tableAt + this.#u32(tableAt + HEAD + SLOT * i), end = this.#bytes.indexOf(0, start);
    if (end < 0)
      throw new Error(`the BYML string at ${hex(start)} has no end`);
    return utf8(this.#bytes, start, end);
  }

  #node(at: number): BymlValue {
    const type = this.#bytes[at], n = this.#count(at);
    if (type === DICT) {
      const dict: { [key: string]: BymlValue } = {};
      for (let i = 0; i < n; i++) {
        const entry = at + HEAD + DICT_ENTRY * i, word = this.#u32(entry);
        const key = this.#key(word), value = this.#slot(word >>> TYPE_SHIFT, entry + SLOT);
        if (key === PROTOTYPE_KEY)
          Object.defineProperty(dict, key, { value, enumerable: true, writable: true, configurable: true });
        else
          dict[key] = value;
      }
      return dict;
    }
    if (type !== ARRAY)
      throw new Error(`BYML node type ${hex(type)} at ${hex(at)} is not read`);
    const slots = at + HEAD + ((n + SLOT - 1) & ~(SLOT - 1)), list = new Array<BymlValue>(n);
    for (let i = 0; i < n; i++)
      list[i] = this.#slot(this.#bytes[at + HEAD + i], slots + SLOT * i);
    return list;
  }

  #slot(type: number, at: number): BymlValue {
    const view = this.#view;
    switch (type) {
      case STRING:
        return cached(this.#strings, this.#u32(at), this.#string);
      case ARRAY:
      case DICT:
        return this.#node(this.#u32(at));
      case BOOL:
        return this.#u32(at) !== 0;
      case INT:
        return view.getInt32(at, true);
      case FLOAT:
        return view.getFloat32(at, true);
      case UINT:
        return this.#u32(at);
      case INT64:
        return view.getBigInt64(this.#u32(at), true);
      case UINT64:
        return view.getBigUint64(this.#u32(at), true);
      case DOUBLE:
        return view.getFloat64(this.#u32(at), true);
      case NULL:
        return null;
    }
    throw new Error(`BYML value type ${hex(type)} at ${hex(at)} is not read`);
  }
}
