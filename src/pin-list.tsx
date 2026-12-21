import { Box, Canvas, createCanvas, mount, styles, type CanvasHandle } from "longshot/ui";
import { ARROW_SHEET } from "./data.ts";
import { fit, measure, write } from "./font.ts";
import { HUD_ROOTS } from "./hud-roots.ts";
import { MAX_PINS, PIN_WORDS_PER_FRAME } from "./limits.ts";
import { pictureOf, type Picture } from "./pictures.tsx";
import { HERE_CELL, NO_ARROW, type Guide, type Info } from "./pin-guide.ts";
import { drawRise } from "./rise.ts";
import { HUD_CORNER_MARGIN, TINT } from "./theme.ts";

type Said = { title: string; guide: Guide; warn: string };
type HudRow = { arrow: CanvasHandle; words: CanvasHandle; rise: CanvasHandle; cell: number; said: Said | null;
  risen: string };

const ROW_H = 40, PIC = 40, ARROW = 40, WORDS_W = 640, BASELINE = 29, PAD_X = 6, WORDS_GAP = 14;
const NAME_PX = 30, DIST_PX = 26, AREA_PX = 24;
const WARN_LINE_H = 28;
const RISE_W = 120, RISE_H = 26, RISE_PX = 20, RISE_BASELINE = 20;
const SHEET = "icons/arrow.png", SHEET_CELL = ARROW_SHEET.cell, CELLS_PER_ROW = ARROW_SHEET.row;
const SHEET_W = SHEET_CELL * CELLS_PER_ROW, SHEET_H = SHEET_CELL * Math.ceil((HERE_CELL + 1) / CELLS_PER_ROW);
const UNDRAWN = -2;

const hudRows: HudRow[] = Array.from({ length: MAX_PINS }, () => ({ arrow: createCanvas(), words: createCanvas(),
  rise: createCanvas(), cell: UNDRAWN, said: null, risen: "" }));
const listStyles = styles({
  list: { flexDirection: "column", alignItems: "start", gap: { height: 2 } },
  row: { flexDirection: "row", alignItems: "start", gap: { width: 4 } },
  pic: { size: { width: PIC, height: PIC }, flexShrink: 0 },
  cell: { size: { width: PIC, height: PIC + RISE_H }, flexShrink: 0 },
  rise: { position: "absolute", inset: { left: (PIC - RISE_W) / 2, top: PIC }, size: { width: RISE_W, height: RISE_H } },
  arrow: { size: { width: ARROW, height: ARROW }, flexShrink: 0 },
  words: { size: { width: WORDS_W, height: ROW_H }, flexShrink: 0 },
  wordsWarned: { size: { width: WORDS_W, height: ROW_H + WARN_LINE_H }, flexShrink: 0 },
  none: { display: "none" },
});
let listed: { rows: Info[]; warned: boolean[] } = { rows: [], warned: [] };
let listHidden = true;
let wordsFrom = 0;

function PinList(props: { rows: Info[]; warned: boolean[]; hidden: boolean }) {
  return (
    <Box style={props.hidden ? listStyles.none : listStyles.list}>
      {props.rows.map((i, k) => (
        <Box style={listStyles.row}>
          <Box style={listStyles.cell}>
            {pictureOf(i, listStyles.pic) ?? <Box style={listStyles.pic} />}
            <Canvas canvas={hudRows[k].rise} style={listStyles.rise} />
          </Box>
          <Canvas canvas={hudRows[k].arrow} style={listStyles.arrow} />
          <Canvas canvas={hudRows[k].words} style={props.warned[k] ? listStyles.wordsWarned : listStyles.words} />
        </Box>
      ))}
    </Box>
  );
}

const hud = mount(<PinList rows={[]} warned={[]} hidden />, { surface: "hud", id: HUD_ROOTS.pins,
  region: "bottom-left", margin: HUD_CORNER_MARGIN, hideWithGame: true });

function drawArrow(row: HudRow, cell: number) {
  if (row.cell === cell)
    return;
  row.cell = cell;
  row.arrow.redraw((d) => {
    if (cell === NO_ARROW)
      return;
    const k = ARROW / SHEET_CELL, x = (cell % CELLS_PER_ROW) * ARROW, y = Math.floor(cell / CELLS_PER_ROW) * ARROW;
    d.clip({ x: 0, y: 0, w: ARROW, h: ARROW },
      (c) => c.image(SHEET, { x: -x, y: -y, w: SHEET_W * k, h: SHEET_H * k, fit: "fill" }));
  });
}

function drawWords(row: HudRow, title: string, g: Guide, warn: string): boolean {
  const s = row.said;
  if (s && s.title === title && s.warn === warn && s.guide.words === g.words && s.guide.showsArea === g.showsArea)
    return false;
  row.said = { title, guide: g, warn };
  row.words.redraw((d) => {
    const px = g.showsArea ? AREA_PX : DIST_PX;
    const tail = g.words ? WORDS_GAP + measure(g.words, px) : 0;
    const name = fit(title, NAME_PX, WORDS_W - PAD_X - tail - PAD_X, true);
    const x = write(d, name, PAD_X, BASELINE, NAME_PX, TINT.title, true);
    if (g.words)
      write(d, g.words, x + WORDS_GAP, BASELINE, px, g.showsArea ? TINT.quiet : TINT.accent);
    if (warn)
      write(d, fit(warn, DIST_PX, WORDS_W - 2 * PAD_X), PAD_X, BASELINE + WARN_LINE_H, DIST_PX, TINT.warning);
  });
  return true;
}

function drawRiseCell(row: HudRow, g: Guide) {
  const said = `${Math.sign(g.rise)}|${g.riseWords}`;
  if (row.risen === said)
    return;
  row.risen = said;
  row.rise.redraw((d) => {
    if (g.rise)
      drawRise(d, g.rise, g.riseWords, RISE_W / 2, RISE_BASELINE, RISE_PX);
  });
}

const pictureKey = (p: Picture) => p.pic ?? p.map ?? p.img ?? p.icon ?? "";

export function showPinList(rows: Info[], guides: Guide[], warns: string[]) {
  const same = rows.length === listed.rows.length && rows.every((i, k) => i.key === listed.rows[k].key &&
    pictureKey(i) === pictureKey(listed.rows[k]) && !!warns[k] === listed.warned[k]);
  if (!same || listHidden) {
    if (!same)
      for (const row of hudRows) {
        row.cell = UNDRAWN;
        row.said = null;
        row.risen = "";
      }
    listed = { rows, warned: warns.map(Boolean) };
    listHidden = false;
    hud.update(<PinList rows={listed.rows} warned={listed.warned} hidden={false} />);
    return;
  }
  rows.forEach((_, k) => {
    drawArrow(hudRows[k], guides[k].arrow);
    drawRiseCell(hudRows[k], guides[k]);
  });
  const from = wordsFrom;
  let drawn = 0;
  for (let n = 0; n < rows.length && drawn < PIN_WORDS_PER_FRAME; n++) {
    const k = (from + n) % rows.length;
    if (drawWords(hudRows[k], rows[k].title, guides[k], warns[k])) {
      drawn++;
      wordsFrom = k + 1;
    }
  }
}

export function hidePinList() {
  if (listHidden)
    return;
  listHidden = true;
  hud.update(<PinList rows={listed.rows} warned={listed.warned} hidden />);
}

export function pinListHidden(): boolean {
  return listHidden;
}
