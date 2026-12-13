import { Icon, Image, styles, type StyleRef, type UiElement } from "longshot/ui";
import { OWN_SCALE } from "./data.ts";

export type Picture = { pic?: string; icon?: "heart"; img?: string };

const HEART_TINT = "#ff6060";
const ownScale = styles(Object.fromEntries([...OWN_SCALE].map(([pic, scale]) => [pic, { scale }])));

export function pictureOf(p: Picture, style: StyleRef): UiElement | null {
  return p.pic ? <Icon item={p.pic} style={[style, ownScale[p.pic]]} />
    : p.img ? <Image src={p.img} fit="contain" style={style} />
    : p.icon ? <Icon name={p.icon} style={style} tint={HEART_TINT} /> : null;
}
