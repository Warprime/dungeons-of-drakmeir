# Sound

## Sound effects (v0.19, Eric 2026-12-15)
- **Free to give away:** every recorded clip but one comes from a CC0 pack (public domain: no credit needed, fine in a free public game). Eric's store-bought sounds are not used, since their licences may not allow giving the files away. The exception is the death stinger, Eric's own "The Tower Falls" (made with Suno on his paid plan, which gives him the rights to use it; first used in his Wizard's Tower game).
- **Packs** (from OpenGameArt): *Interface Sounds* and *50 RPG Sound Effects* by Kenney, *RPG Sound Pack* by artisticdude, *100 CC0 SFX* and *75 CC0 breaking / falling / hit sfx* by rubberduck. A footsteps pack (CC-BY, needs credit) was left out.
- **Files:** originals in `audio/sfx/` (named `<sound>-<n>`, with `credits.md` listing the pack and original file of each); the game's copies in `app/assets/sounds/` are trimmed, mono, peak-normalised 64 kbps MP3s (MP3 plays everywhere, iPhones included). About 270 KB for all of them.
- **Data:** `app/data/sounds.json`. A sound with `files` plays them in turn (so steps and hits vary without using the game's dice), at `volume` × `master`. Without files, or before they load, the generated tone or noise recipe plays. Clips load after the first tap (when audio unlocks), so they don't slow the first load.
- **Code:** `app/js/core/sfx.js` plays on `EventBus` `'sfx' { name }`; game code calls `sound('name')` / `ctx.sound?.('name')`.
- **Listen:** `tools/sound-board.html` (dev only) plays every sound and each clip at its game volume.

| Sound | When |
|---|---|
| click | any button |
| step | each step |
| hit | your melee blow lands |
| sneak | a sneak attack: a knife draw played with the hit, so it lands heavier |
| kill / killPerson | something dies: a wet squelch, or a death grunt for people-like creatures (goblins, troll, ogre: `killByFaction` beastkin, giants) |
| trap | a trap goes off, or the lair seals (a chop) |
| shriek | a shrieker or alarm creature screams (4 ghostly screeches) |
| stairs | going down: three footsteps, each lower and softer |
| death | you die: Eric's stinger |
| shoot | anything flies (thrown rock, arrow, monster shot) |
| thud | a thrown rock hits |
| bite | a monster attacks you |
| zap | you zap a wand |
| gold / pickup | picking up gold / an item or ammo |
| drink / read / equip | potion, scroll, putting gear on |
| chest / unlock / hammer | a chest opens / a key opens its lock / you hammer the lock |

Still generated tones: hurt, bump, stretch, ambush, level-up. (Swing was removed: you never miss, so a hit always covers it.)

## Adding or swapping a clip
Put the original in `audio/sfx/<sound>-<n>.<ext>`, make the MP3 the same way (trim leading silence, mono, normalise to −1 dB peak, 64 kbps), drop it in `app/assets/sounds/`, and list it under that sound's `files`. Only CC0 (or sounds Eric made himself).

## Music
Not yet. Eric's Suno tracks (paid plan) don't fit the game's mood; revisit later. When music comes, Settings gets a separate Music on/off.
