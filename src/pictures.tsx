import { Icon, Image, styles, type StyleRef, type UiElement } from "longshot/ui";
import { isKind, LOOKS, type Look, type MapPicture, type Row } from "./data.ts";

export type Picture = { pic?: string; icon?: "heart"; img?: string; map?: string };

const HEART_TINT = "#ff6060";
const GAME_PICTURE_FILL = 0.85;
const scaledUp = (fill: number) => ({ scale: Math.max(1, GAME_PICTURE_FILL / fill) });
const ownScale = styles(Object.fromEntries(Object.values(LOOKS.kinds).flatMap((look) =>
  ("file" in look.icon && look.fill ? [[look.icon.file, scaledUp(look.fill)]] : []))));

export function rowLook(row: Row, look: Look): { icon: MapPicture; done?: MapPicture; scale: readonly number[] } {
  const own = row.song === undefined ? undefined : look.games?.[`${row.song}`];
  return own ? { icon: { game: own.game }, done: { game: own.game }, scale: own.scale }
    : { icon: look.icon, done: look.done, scale: look.scale };
}

const shown = (icon: MapPicture): Picture => ("file" in icon ? { img: icon.file } : { map: icon.game });

export function ownKindPicture(kind: string): Picture | null {
  const icon = isKind(kind) ? LOOKS.kinds[kind]?.icon : undefined;
  return icon ? shown(icon) : null;
}

export function rowPicture(row: Row): Picture {
  const look = LOOKS.kinds[row.kind];
  return look ? shown(rowLook(row, look).icon) : {};
}

export function pictureOf(p: Picture, style: StyleRef): UiElement | null {
  return p.pic ? <Icon item={p.pic} style={style} />
    : p.map ? <Icon mapIcon={p.map} style={style} />
    : p.img ? <Image src={p.img} fit="contain" style={[style, ownScale[p.img]]} />
    : p.icon ? <Icon name={p.icon} style={style} tint={HEART_TINT} /> : null;
}
