import { measure as layOut, type Draw } from "longshot/ui";
import { cached } from "./cached.ts";

const FONT = "game";
const BASELINE_EM = 0.95;
const OUTLINE = { color: "#1c1106", em: 1 / 16 } as const;
const DROP_SHADOW = { color: "#00000096", em: 1 / 8 } as const;
const ELLIPSIS = "…";
const CHECK_MARK = "✓", CHECK_MARK_ADVANCE_EM = 0.8;
const CHECK_MARK_POINTS_EM: [number, number][] = [[0.12, -0.33], [0.32, -0.1], [0.7, -0.62]];
const CHECK_MARK_STROKE = { leastPx: 1.5, em: 0.1 } as const;

const widths = new Map<string, number>();

function width(piece: string, size: number, bold: boolean): number {
  if (!piece)
    return 0;
  if (piece === CHECK_MARK)
    return CHECK_MARK_ADVANCE_EM * size;
  return cached(widths, `${size}|${bold}|${piece}`,
    () => layOut(piece, { font: FONT, fontSize: size, fontWeight: bold ? "bold" : "normal" }).width);
}

export function measure(text: string, size: number, bold = false): number {
  const words = text.split(" ");
  return words.reduce((w, word) => w + width(word, size, bold), (words.length - 1) * width(" ", size, bold));
}

export function wrap(text: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [], space = width(" ", size, bold);
  let line = "", w = 0;
  for (const word of text.split(" ")) {
    const t = (line ? w + space : 0) + width(word, size, bold);
    if (t <= max) {
      line = line ? `${line} ${word}` : word;
      w = t;
      continue;
    }
    if (line)
      out.push(line);
    line = word;
    w = width(word, size, bold);
    if (w <= max)
      continue;
    line = "";
    w = 0;
    for (const ch of word) {
      if (line && w + width(ch, size, bold) > max) {
        out.push(line);
        line = "";
        w = 0;
      }
      line += ch;
      w += width(ch, size, bold);
    }
  }
  if (line || !out.length)
    out.push(line);
  return out;
}

export function fit(text: string, size: number, max: number, bold = false): string {
  if (measure(text, size, bold) <= max)
    return text;
  const room = max - width(ELLIPSIS, size, bold);
  let out = "", w = 0;
  for (const ch of text) {
    const a = width(ch, size, bold);
    if (w + a > room)
      break;
    out += ch;
    w += a;
  }
  return out.trimEnd() + ELLIPSIS;
}

export type Stroke = { points: [number, number][]; tint: `#${string}` };

export function strokes(d: Draw, lines: Stroke[], width: number) {
  for (const { points } of lines)
    d.path({ points, stroke: OUTLINE.color, lineWidth: 2 * width });
  for (const { points, tint } of lines)
    d.path({ points, stroke: tint, lineWidth: width });
}

function drawCheckMark(d: Draw, x: number, y: number, size: number, tint: `#${string}`) {
  const points = CHECK_MARK_POINTS_EM.map(([px, py]): [number, number] => [x + px * size, y + py * size]);
  strokes(d, [{ points, tint }], Math.max(CHECK_MARK_STROKE.leastPx, CHECK_MARK_STROKE.em * size));
}

export function write(d: Draw, text: string, x: number, y: number, size: number, tint: `#${string}`,
  bold = false): number {
  const top = y - BASELINE_EM * size;
  for (const [i, part] of text.split(CHECK_MARK).entries()) {
    if (i > 0) {
      drawCheckMark(d, x, y, size, tint);
      x += CHECK_MARK_ADVANCE_EM * size;
    }
    if (!part)
      continue;
    d.text(part, { x, y: top, size, color: tint, font: FONT, weight: bold ? "bold" : "regular", shadow: OUTLINE.color,
      shadowWidth: OUTLINE.em * size, shadowRing: true,
      dropShadow: { color: DROP_SHADOW.color, y: DROP_SHADOW.em * size } });
    x += measure(part, size, bold);
  }
  return x;
}
