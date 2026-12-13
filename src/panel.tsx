import { t } from "longshot/i18n";
import { Box, ButtonPrompt, Canvas, createCanvas, Image, mount, type CanvasHandle, type UiElement } from "longshot/ui";
import { cached } from "./cached.ts";
import { describe, type Line } from "./describe.ts";
import { wrap, write } from "./font.ts";
import { onOpt } from "./options.ts";
import { pictureOf } from "./pictures.tsx";
import { gameText, textsVersion } from "./texts.ts";
import { TINT } from "./theme.ts";

type TextStyle = { px: number; lineHeight: number; tint: `#${string}`; bold?: boolean };
type Placed = { y: number; h: number; wordsX: number; style: TextStyle; words: string[]; pic: UiElement | null };
type PlacedWords = { x: number; y: number; words: string; style: TextStyle };
type Prepared = { height: number; pinY: number; pics: UiElement[]; words: CanvasHandle };

const PANEL_W = 540, PAD_X = 4, GAP_X = 8, ROW_GAP = 2;
const PIC_SIZE = 32, TITLE_PIC_SIZE = 44, PROMPT_SIZE = 28, SOLD_INDENT = 28;
const LETTER_HEIGHT_PER_PX = 0.64;
const TEXT_STYLES: Record<"title" | "text" | "state" | "dim" | "warn", TextStyle> = {
  title: { px: 30, lineHeight: 38, tint: TINT.title, bold: true },
  text: { px: 22, lineHeight: 28, tint: "#f4ecd8" },
  state: { px: 22, lineHeight: 28, tint: TINT.state },
  dim: { px: 20, lineHeight: 26, tint: TINT.quiet },
  warn: { px: 22, lineHeight: 28, tint: TINT.warning },
};
const PIN_LINE_H = Math.max(PROMPT_SIZE, TEXT_STYLES.dim.lineHeight);
const PIN_WORDS_W = PANEL_W - PROMPT_SIZE - GAP_X;

const wraps = new Map<string, string[]>();
const pinCanvas = createCanvas();
const described = new Map<string, Prepared>();
let describedIn = textsVersion();
let pinLine: boolean | null = null;
let shownKey: string | null = "";
let shownP: Prepared | null = null;
let face: string | null = null;

const centredBaseline = (style: TextStyle) => Math.round((style.lineHeight + LETTER_HEIGHT_PER_PX * style.px) / 2);

function wrapped(words: string, style: TextStyle, width: number): string[] {
  return cached(wraps, `${style.px}|${style.bold}|${width}|${words}`,
    () => wrap(words, style.px, width - 2 * PAD_X, style.bold));
}

function drawPin(pinned: boolean) {
  const style = TEXT_STYLES.dim, words = wrapped(gameText(pinned ? "map.unpin" : "map.pin"), style, PIN_WORDS_W);
  const y = (PIN_LINE_H - style.lineHeight) / 2 + centredBaseline(style);
  pinCanvas.redraw((d) => write(d, words[0] ?? "", PAD_X, y, style.px, style.tint));
}

function textStyleOf(l: Line, isTitle: boolean): TextStyle {
  return isTitle ? TEXT_STYLES.title : l.state ? TEXT_STYLES.state : l.warn ? TEXT_STYLES.warn
    : l.dim ? TEXT_STYLES.dim : TEXT_STYLES.text;
}

function layout(ls: Line[]): { rows: Placed[]; height: number } {
  let y = 0;
  const rows = ls.map((l, i) => {
    const isTitle = i === 0, hasPicture = !!(l.pic || l.img);
    const side = hasPicture ? (isTitle ? TITLE_PIC_SIZE : PIC_SIZE) : l.icon ? PIC_SIZE : 0;
    const style = textStyleOf(l, isTitle);
    const indent = l.under ? SOLD_INDENT : 0;
    const wordsX = indent + (side ? side + GAP_X : 0);
    const words = wrapped(l.text, style, PANEL_W - wordsX);
    const h = Math.max(side, words.length * style.lineHeight);
    const box = { position: "absolute", inset: { left: indent, top: y + (h - side) / 2 },
      size: { width: side, height: side } } as const;
    const pic = pictureOf(l, box);
    const row = { y, h, wordsX, style, words, pic };
    y += h + ROW_GAP;
    return row;
  });
  return { rows, height: Math.max(0, y - ROW_GAP) };
}

function prepare(ls: Line[]): Prepared {
  const { rows, height } = layout(ls);
  const placed: PlacedWords[] = [];
  for (const r of rows) {
    const top = r.y + (r.h - r.words.length * r.style.lineHeight) / 2, base = centredBaseline(r.style);
    r.words.forEach((words, k) =>
      placed.push({ x: r.wordsX + PAD_X, y: top + k * r.style.lineHeight + base, words, style: r.style }));
  }
  const words = createCanvas();
  words.redraw((d) => placed.forEach((p) => write(d, p.words, p.x, p.y, p.style.px, p.style.tint, p.style.bold)));
  const pinY = height + ROW_GAP;
  return { height: pinY + PIN_LINE_H, pinY, pics: rows.flatMap((r) => (r.pic ? [r.pic] : [])), words };
}

function Panel(props: { p: Prepared | null; face?: string | null }) {
  const p = props.p;
  const promptTop = p ? p.pinY + (PIN_LINE_H - PROMPT_SIZE) / 2 : 0;
  const promptAt = p ? { position: "absolute" as const, inset: { left: 0, top: promptTop },
    size: { width: PROMPT_SIZE, height: PROMPT_SIZE } } : null;
  return (
    <Box style={{ size: { width: PANEL_W, height: p?.height ?? 0 } }}>
      {p ? <Canvas key="words" canvas={p.words} style={{ position: "absolute", inset: { left: 0, top: 0 },
        size: { width: PANEL_W, height: p.pinY } }} /> : null}
      {p?.pics}
      {promptAt ? (props.face
        ? <Image key="pinFace" src={`icons/prompt-${props.face}.png`} fit="contain" style={promptAt} />
        : <ButtonPrompt key="pinCap" action="confirm" style={promptAt} />) : null}
      {p ? <Canvas key="pin" canvas={pinCanvas} style={{ position: "absolute", inset: { left: PROMPT_SIZE + GAP_X,
        top: p.pinY }, size: { width: PIN_WORDS_W, height: PIN_LINE_H } }} /> : null}
    </Box>
  );
}

const panel = mount(<Panel p={null} />, { surface: "hud", id: "pointer-panel", title: t("hud.panel"),
  region: "bottom-left", margin: 40, hideWithGame: false });

function updatePanel() {
  panel.update(<Panel p={shownP} face={face} />);
}

export function setPromptFace(next: string | null) {
  if (next === face)
    return;
  face = next;
  updatePanel();
}

export function forgetPanels() {
  described.clear();
  describedIn = textsVersion();
  pinLine = null;
  if (shownKey !== "")
    shownKey = null;
}

export function followTexts() {
  if (textsVersion() !== describedIn)
    forgetPanels();
}

export function showPanel(key: string, entry: string | null, page: string, pinned: boolean, mayDraw: boolean): boolean {
  if (entry !== null && pinned !== pinLine) {
    pinLine = pinned;
    drawPin(pinned);
  }
  const k = entry === null ? "" : key;
  if (k === shownKey)
    return false;
  let p = entry === null ? null : described.get(k) ?? null;
  const fresh = entry !== null && !p;
  if (fresh) {
    if (!mayDraw)
      return false;
    p = prepare(describe(entry, page));
    described.set(k, p);
  }
  shownKey = k;
  shownP = p;
  updatePanel();
  return fresh;
}

onOpt(["hints", "totals"], forgetPanels);
