import { t } from "longshot/i18n";
import { global } from "longshot/storage";
import { every } from "longshot/time";
import { Box, mount, Scroll, share, styles, Text, useEffect, useRef, useState, Window, type StyleRef,
  type UiNode } from "longshot/ui";
import { Badge, Button, Checkbox, Column, Grid, Row, Tabs } from "longshot/ui/kit";
import { dataLines, everyIcon, mapFacts, moreLines, MOST_ROWS, pinLines, pinsTable, refusalLines, report, saidLines,
  screenNow, scriptLimits, tiles, type MapFacts, type Table, type Tile, type Tone } from "./debug-facts.ts";
import { aloneInAFrame } from "./frames.ts";
import { busyReading, readAgain } from "./gamedata/start.ts";
import { fitScreen, hudSize } from "./hud.ts";
import { fitLogLine, info, orWarn } from "./log.ts";

const TITLE = "Hero's Chronicle", READ_EVERY_S = 0.25;
const TAB_KEY = "debug/tab", TABS = ["map", "data", "pins"] as const;
const PAD = 16, GAP = 12, TILES_A_ROW = 3, SCROLL_GUTTER = 28;
const HOSTED_SHARE = { width: 0.7, height: 0.8 }, TITLE_BAR = 54;
const COUNT_W = 160, YES_NO_W = 110;
const KINDS_TABLE = { tracks: ["1fr", COUNT_W, COUNT_W, COUNT_W, COUNT_W], centred: [1, 2, 3, 4] };
const PINS_TABLE = { tracks: ["1fr", COUNT_W, COUNT_W], centred: [1, 2] };
const ICONS_TABLE = { tracks: ["2fr", "1fr", YES_NO_W, YES_NO_W, YES_NO_W, "2fr"], centred: [2, 3, 4] };

const s = styles({
  page: { flexDirection: "column", size: { width: "100%", height: "100%" }, padding: PAD, gap: GAP,
    background: "$card", borderRadius: "$radius" },
  header: { flexDirection: "column", gap: 8, flexShrink: 0 },
  tile: { flexDirection: "column", gap: 2, minSize: { width: 0 },
    padding: { left: 12, right: 12, top: 6, bottom: 6 }, border: 2, borderColor: "$border", borderRadius: "$radius" },
  actions: { flexDirection: "row", alignItems: "center", gap: GAP },
  report: { flexShrink: 0 },
  notes: { flexDirection: "column", gap: 2, flexGrow: 1, flexShrink: 1, minSize: { width: 0 } },
  fill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: "column", minSize: { width: 0, height: 0 } },
  panel: { flexGrow: 1, size: { width: "100%" }, minSize: { height: 0 }, padding: { top: 8, right: SCROLL_GUTTER } },
  small: { fontSize: "$text.small" },
  bold: { fontWeight: "bold" },
  heading: { fontWeight: "bold", color: "$accent" },
  centred: { flexDirection: "row", justifyContent: "center", minSize: { width: 0 } },
  ink: { color: "$ink" },
  muted: { color: "$muted" },
  good: { color: "$good" },
  warn: { color: "$warn" },
  danger: { color: "$danger" },
});
const TONE: Record<Tone, StyleRef> = { ink: s.ink, good: s.good, warn: s.warn, danger: s.danger };

type MapRead = { facts: MapFacts; refusals: readonly string[]; icons: Table | null };
type TabRead = { tab: "map"; map: MapRead } | { tab: "none"; lines: readonly string[] }
  | { tab: "data"; lines: readonly string[]; busy: boolean } | { tab: "pins"; table: Table; lines: readonly string[] };

function Line({ style, children }: { style?: StyleRef; children: string }): UiNode {
  return <Text maxLines={1} style={style}>{children}</Text>;
}

const Muted = ({ lines }: { lines: readonly string[] }) =>
  <Column gap={4}>{lines.map((l, i) => <Text key={i} style={[s.small, s.muted]}>{l}</Text>)}</Column>;

function TileBox({ tile }: { tile: Tile }): UiNode {
  return (
    <Box style={s.tile}>
      <Line style={[s.small, s.muted]}>{tile.label}</Line>
      <Line style={[s.bold, TONE[tile.tone]]}>{tile.value}</Line>
      <Line style={[s.small, s.muted]}>{tile.sub}</Line>
    </Box>
  );
}

type Shape = { tracks: readonly (number | string)[]; centred: readonly number[] };

function TableGrid({ table, shape }: { table: Table; shape: Shape }): UiNode {
  const cell = (key: string, i: number, text: string, style: StyleRef) => (shape.centred.includes(i)
    ? <Box key={key} style={s.centred}><Line style={style}>{text}</Line></Box>
    : <Line key={key} style={style}>{text}</Line>);
  return (
    <Column gap={6}>
      <Grid columns={shape.tracks} gap={8}>
        {table.head.map((h, i) => cell(`h${i}`, i, h, [s.small, s.bold]))}
        {table.rows.flatMap((r, row) => r.map((c, i) => cell(`${row}:${i}`, i, c, s.small)))}
      </Grid>
      {table.more ? <Muted lines={moreLines(table.more)} /> : null}
    </Column>
  );
}

function MapTab({ facts, refusals, icons, all, onAll }: MapRead & { all: boolean;
  onAll: (on: boolean) => void }): UiNode {
  return (
    <Column gap={14}>
      <Line style={s.heading}>{facts.heading}</Line>
      {facts.refused ? <Badge tone="danger">{t("debug.map.refused")}</Badge> : null}
      <TableGrid table={facts.kinds} shape={KINDS_TABLE} />
      <Line style={s.heading}>{t("debug.map.game")}</Line>
      {facts.game.length ? null : <Muted lines={[t("debug.map.gameNone")]} />}
      <Row gap={8} wrap>
        {facts.game.map((g) => <Badge key={g}>{g}</Badge>)}
        <Badge tone="accent">{facts.counters}</Badge>
      </Row>
      <Line style={s.heading}>{t("debug.map.refusals")}</Line>
      <Muted lines={refusals} />
      <Checkbox label={t("debug.map.every.l")} help={t("debug.map.every.h", { n: `${MOST_ROWS}` })} value={all}
        onChange={onAll} />
      {icons ? <TableGrid table={icons} shape={ICONS_TABLE} /> : null}
    </Column>
  );
}

function DataTab({ lines, busy }: { lines: readonly string[]; busy: boolean }): UiNode {
  return (
    <Column gap={14}>
      <Muted lines={lines} />
      <Row>
        <Button label={t("debug.data.again.l")} help={t("debug.data.again.h")} disabled={busy} onPress={readAgain}>
          <Line>{t("debug.data.again.l")}</Line>
        </Button>
      </Row>
    </Column>
  );
}

function PinsTab({ table, lines }: { table: Table; lines: readonly string[] }): UiNode {
  return (
    <Column gap={14}>
      <TableGrid table={table} shape={PINS_TABLE} />
      <Muted lines={lines} />
    </Column>
  );
}

function readTab(tab: number, all: boolean): TabRead {
  if (TABS[tab] === "data")
    return { tab: "data", lines: dataLines(), busy: busyReading() };
  if (TABS[tab] === "pins")
    return { tab: "pins", table: pinsTable(), lines: pinLines() };
  const now = screenNow();
  return now ? { tab: "map", map: { facts: mapFacts(now.on, now.page), refusals: refusalLines(MOST_ROWS),
    icons: all ? everyIcon(now.on, now.page) : null } } : { tab: "none", lines: [t("debug.map.none")] };
}

function panelOf(read: TabRead, all: boolean, onAll: (on: boolean) => void): UiNode {
  if (read.tab === "data")
    return <DataTab lines={read.lines} busy={read.busy} />;
  if (read.tab === "pins")
    return <PinsTab table={read.table} lines={read.lines} />;
  if (read.tab === "none")
    return <Muted lines={read.lines} />;
  return <MapTab {...read.map} all={all} onAll={onAll} />;
}

function savedTab(): number {
  const kept = orWarn("the debug page's last tab can't be read", () => global.get(TAB_KEY));
  return typeof kept === "number" && Number.isInteger(kept) && kept >= 0 && kept < TABS.length ? kept : 0;
}

function useRereadEvery(seconds: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const sub = every(seconds, () => setTick((n) => n + 1));
    return () => sub.off();
  }, []);
}

function useShared<T>(now: T): T {
  const kept = useRef(now);
  kept.current = share(kept.current, now);
  return kept.current;
}

function useSaidOnChange(lines: readonly string[]) {
  const said = useRef<readonly string[]>([]);
  useEffect(() => {
    lines.forEach((line, i) => {
      if (line !== said.current[i])
        info(fitLogLine(`debug page: ${line}`));
    });
    said.current = lines;
  }, [lines.join("\n")]);
}

function DebugBody(): UiNode {
  useRereadEvery(READ_EVERY_S);
  const [tab, setTab] = useState(savedTab);
  const [all, setAll] = useState(false);
  const [reported, setReported] = useState(false);
  const header = useShared(tiles());
  const reads = useRef<(TabRead | undefined)[]>([]);
  reads.current[tab] = share(reads.current[tab], readTab(tab, all));
  useSaidOnChange(saidLines(header));
  const choose = (i: number) => {
    setTab(i);
    orWarn("the debug page's last tab can't be kept", () => global.set(TAB_KEY, i));
  };
  const writeReport = () => {
    for (const line of report())
      info(line);
    setReported(true);
  };
  return (
    <Box style={s.page}>
      <Box style={s.header}>
        <Grid columns={TILES_A_ROW} gap={8}>{header.map((tile) => <TileBox key={tile.label} tile={tile} />)}</Grid>
        <Box style={s.actions}>
          <Button label={t("debug.report.l")} help={t("debug.report.h")} onPress={writeReport} style={s.report}>
            <Line>{t("debug.report.l")}</Line>
          </Button>
          <Box style={s.notes}>
            <Line style={[s.small, s.muted]}>{reported ? t("debug.report.done") : t("debug.elsewhere")}</Line>
            <Line style={[s.small, s.muted]}>{t("debug.script.counted", { limits: scriptLimits() })}</Line>
          </Box>
        </Box>
      </Box>
      <Tabs titles={TABS.map((name) => t(`debug.tabs.${name}`))} selected={tab} style={s.fill} onChange={choose}>
        {TABS.map((name, i) => {
          const read = reads.current[i];
          return <Scroll key={name} style={s.panel}>{read ? panelOf(read, all, setAll) : null}</Scroll>;
        })}
      </Tabs>
    </Box>
  );
}

function placeOnScreen() {
  fitScreen();
  const { width: roomWidth, height: roomHeight } = hudSize;
  const width = Math.round(roomWidth * HOSTED_SHARE.width), whole = Math.round(roomHeight * HOSTED_SHARE.height);
  return { x: Math.round((roomWidth - width) / 2), y: Math.round((roomHeight - whole) / 2), width,
    height: whole - TITLE_BAR };
}

function DebugPage(): UiNode {
  const [open, setOpen] = useState(false);
  return (
    <Window title={TITLE} popOut {...placeOnScreen()} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>
      {open ? <DebugBody /> : null}
    </Window>
  );
}

export function mountDebugPage() {
  aloneInAFrame(() => mount(<DebugPage />, { surface: "debug" }));
}
