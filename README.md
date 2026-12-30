# Hero's Chronicle

The notes of [Zelda Notes](https://github.com/Diefrttt/zelda-notes) on Ocarina of Time's own map: collectibles, chests,
grottos, shops and secrets on the pause map and the minimap, in the game's style. A
[Longshot](https://longshot.magicbean.dev) mod.

![Hyrule Castle Town with the mod's icons](media/castle-town.jpg)

**No game files are included. The map, icons, item pictures, songs' notes, medallions, button icons, names, font and
Navi's voice all come from your own copy of the game, read through Longshot and its Progress catalogue.** The mod only
adds its own drawings: icons for things the game has none for (grottos, cows, gossip stones, silver rupees, gift
givers), the done badges, Navi by your pins, the info panel pictures and the pin arrows.

## Features

- Every collectible and place, ticked the moment it's done.
- Separate maps for young and adult Link, and per dungeon floor.
- Turn each kind on or off, or pick a preset: Vanilla, Collectibles, Everything or 100% helper.
- Point at an icon to see what it holds, what you need to get it, and a tip.
- Pin up to five icons: a list shows the way, and Navi calls out when you're close.
- Skulltula and heart totals from the start.
- English, Russian, Latin American Spanish and Simplified Chinese.

| | |
|:-:|:-:|
| ![Info panel](media/info-panel.jpg) | ![Dungeon floors](media/dungeon-floors.jpg) |
| ![Pins while playing](media/pins-in-play.jpg) | ![The mod's page](media/mod-page.png) |

## Controls

- **F7**: icons on or off. **F6**: pin list on or off.
- Paused map: point with the right stick or the mouse, pin with A (E on the keyboard) or a click, change floors with
  the wheel.
- Settings: Longshot's Mods tab, Hero's Chronicle.
- Turning the mod off in the Mods tab takes effect at once.

## Requirements

Longshot **4.3.0** or newer, or **nightly-1742** or newer on the Nightly channel. The mod changes none of the game's
code, so it isn't tied to one game version.

## Versions

- **2.2.0** is the current release, for Longshot 4.3.0 or newer, or nightly-1742 or newer: get it from the mods list
  in the launcher, or download the `.lsmod` file from the
  [releases page](https://github.com/nicuvam/heros-chronicle/releases) and use **Add mods**, then **Add a file**. Its map data comes from your game through Longshot and its Progress catalogue,
  with the game's own pictures everywhere.
- **1.2.0** is for Longshot nightlies before nightly-1742: download its `.lsmod` file from the
  [1.2.0 release](https://github.com/nicuvam/heros-chronicle/releases/tag/v1.2.0).
- **1.1.0** is for Longshot nightly-1520 to nightly-1527: download its `.lsmod` file from the
  [1.1.0 release](https://github.com/nicuvam/heros-chronicle/releases/tag/v1.1.0). It doesn't load on newer
  nightlies.
- **1.0.0** is for Longshot's stable 4.1.0: download its `.lsmod` file from the
  [1.0.0 release](https://github.com/nicuvam/heros-chronicle/releases/tag/stable-v1.0.0). It comes with the map
  data it needs.

## First start

The first time, the mod reads the map data from your copy of the game: a line at the bottom left shows how far it is,
and the icons come when it is done. It keeps what it read, so later starts use it at once. If another mod changes a
map, the game's flags or the names of items and people, or a new version of this mod reads the map data differently,
it reads it again at the next start in the same way.

## Permissions

Nine, all low risk:

| Permission | Risk | Used for |
|---|---|---|
| Game content (`content.read`) | low | The game's names, items and where things are on its maps |
| Game state (`state.read`) | low | Ticks, ages, floors and where you are for the pin guide |
| Items (`items.read`) | low | Ticking an icon the moment you take what it holds |
| Map (`map.draw`) | low | The icons on the pause map and the minimap, which of the game's own icons show, and the map's cursor |
| Navi (`navi`) | low | Navi's call as you near a pin and reach it |
| Screen (`ui.hud`) | low | The info panel, the pin list, notices, the reading line, and Navi and the cursor's light on the maps |
| Settings page (`ui.settings`) | low | The mod's page in the Mods tab |
| Storage (`storage`) | low | Your settings, your pins and the map data read from your game |
| World (`gfx.world`) | low | The marker over a pinned thing in the world |

No internet access, no code patches, no hooks, no memory access.

## Feedback

Still early, so expect rough edges. Found a misplaced icon, a missing tick or a wrong hint? Please
[open an issue](https://github.com/nicuvam/heros-chronicle/issues), ideally with a screenshot.

## Credits

- **Zelda Notes** by Diefrttt: notes, tips, the list of what there is to find and the Fairy Thought icon.
- **Hyrule Tracker**, **Clawshot** and **OoT Randomizer**: what each check needs.
- **Zelda Maps** (zeldamaps.com): the map markers Zelda Notes is based on.
- **Longshot** and its **Progress** catalogue: where chests, Skulltulas, hearts and beans are, and when they're done.

MIT licensed (LICENSE). Third-party licences: THIRD_PARTY_NOTICES.txt beside the mod's files. AI was used heavily in
making this mod.
