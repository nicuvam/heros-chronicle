import { t } from "longshot/i18n";
import { Box, mount, styles, useSyncExternalStore, type Mounted, type UiNode } from "longshot/ui";
import { Checkbox, Choice, Column, Field, Section } from "longshot/ui/kit";
import { aloneInAFrame } from "./frames.ts";
import { menuLanguage, onMenuLanguage } from "./language.ts";
import { masterOn, onMaster } from "./master.ts";
import { isNaviCall, NAVI_REST_S, naviPreview, naviPreviewed, naviResting, onNaviRest } from "./navi-voice.ts";
import { HIDE_DONE, PRESETS, SECTIONS, THIS_AGE, type ChoiceOption, type Option,
  type ToggleOption } from "./option-list.ts";
import { applyPreset, choiceOf, isOn, onOpt, presetNow, sectionOn, setOpts } from "./options.ts";

const SECTIONS_A_FRAME = 2;
const SWEEP_TALL_PX = 2000, SWEEP_OPACITY = 0.3;
const restSweep = styles({
  sweep: { size: { width: "100%", height: "100%" }, flexDirection: "row", alignItems: "center",
    justifyContent: "end" },
  growing: { flexDirection: "row", flexShrink: 0, size: { width: "200%", height: SWEEP_TALL_PX },
    enter: { scale: 0, duration: NAVI_REST_S, easing: "linear" } },
  before: { flexGrow: 1 },
  swept: { flexGrow: 1, background: "$accent", opacity: SWEEP_OPACITY },
});

type RowProps<O, V> = { o: O; value: V; off: boolean; language: string };

function ToggleRow({ o, value, off }: RowProps<ToggleOption, boolean>) {
  const label = t(`page.opt.${o.id}.l`), help = t(`page.opt.${o.id}.h`);
  return (
    <Field compact label={label}>
      <Checkbox labelled={false} focusKey={`opt:${o.id}`} label={label} help={help} value={value} disabled={off}
        onChange={(v) => setOpts({ [o.id]: v })} onReset={() => setOpts({ [o.id]: o.def })} />
    </Field>
  );
}

function choiceControl(o: ChoiceOption, value: number, label: string, disabled: boolean) {
  const options = o.values.map((v) => t(`page.choices.${o.choices}.${v}`)), at = Math.max(0, o.values.indexOf(value));
  const pick = (i: number) => {
    setOpts({ [o.id]: o.values[i] });
    if (isNaviCall(o.id))
      naviPreview(o.id);
  };
  return <Choice focusKey={`opt:${o.id}`} label={label} help={t(`page.opt.${o.id}.h`)} value={at} disabled={disabled}
    options={options} onChange={pick} onReset={() => setOpts({ [o.id]: o.def })} />;
}

function ChoiceRow({ o, value, off, behind }: RowProps<ChoiceOption, number> & { behind?: UiNode }) {
  const label = t(`page.opt.${o.id}.l`);
  return <Field label={label} behind={behind}>{choiceControl(o, value, label, off)}</Field>;
}

function NaviChoiceRow(props: RowProps<ChoiceOption, number>) {
  const waiting = useSyncExternalStore(onNaviRest, naviResting);
  const filling = useSyncExternalStore(onNaviRest, naviPreviewed) === props.o.id;
  return <ChoiceRow {...props} off={props.off || waiting} behind={filling ? <NaviRestSweep /> : null} />;
}

function NaviRestSweep() {
  return (
    <Box style={restSweep.sweep}>
      <Box style={restSweep.growing}>
        <Box style={restSweep.before} />
        <Box style={restSweep.swept} />
      </Box>
    </Box>
  );
}

function row(o: Option, off: boolean, language: string) {
  if (!("choices" in o))
    return <ToggleRow key={o.id} o={o} value={isOn(o.id)} off={off} language={language} />;
  const Row = isNaviCall(o.id) ? NaviChoiceRow : ChoiceRow;
  return <Row key={o.id} o={o} value={choiceOf(o.id)} off={off} language={language} />;
}

function OptionsPage({ sections, language }: { optionsVersion: number; sections: number; language: string }) {
  const preset = presetNow();
  const label = t("page.preset.l");
  const off = !masterOn();
  return (
    <Column>
      <Section id="zelda-notes-filters" title={t("page.section.filters")}>
        <Field label={label}>
          <Choice focusKey="opt:preset" label={label} help={t("page.preset.h")}
            options={[...PRESETS.map((p) => t(`page.preset.${p.id}`)), t("page.preset.custom")]}
            value={preset < 0 ? PRESETS.length : preset} onChange={(i) => applyPreset(i)} disabled={off} />
        </Field>
        {row(HIDE_DONE, off, language)}
        {row(THIS_AGE, off, language)}
      </Section>
      {SECTIONS.slice(0, sections).map((s) => {
        const n = sectionOn(s.id);
        return (
          <Section key={s.id} id={`zelda-notes-${s.id}`} title={t(`page.section.${s.id}`)} shut
            value={t("page.sectionOn", { on: `${n.on}`, all: `${n.all}` })}>
            {s.options.map((o) => row(o, off, language))}
          </Section>
        );
      })}
    </Column>
  );
}

let optionsVersion = 0, sectionsBuilt = 0;
let page: Mounted | null = null;
const pageNow = () => <OptionsPage optionsVersion={optionsVersion} sections={sectionsBuilt}
  language={menuLanguage()} />;
const showPage = () => page?.update(pageNow());
const redraw = () => {
  optionsVersion++;
  showPage();
};

export function mountSettingsPage() {
  aloneInAFrame(() => {
    page = mount(pageNow(), { surface: "settings", title: "" });
  });
  for (let i = 0; i < SECTIONS.length; i += SECTIONS_A_FRAME)
    aloneInAFrame(() => {
      sectionsBuilt += SECTIONS_A_FRAME;
      showPage();
    });
  onOpt(null, redraw);
  onMaster(redraw);
  onMenuLanguage(showPage);
}
