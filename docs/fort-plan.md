# The Keep: plan (started 2026-12-25): DRAFT for Eric to approve

The fifth dungeon, for the **2027-01-20** release (docs/releases.md). The lore already has a place for
it (docs/world.md): "in the ruins of the outer keeps, criminals and madmen who fled the law have
built fortresses of their own." The Wizard Tower waits until there is furniture art (bookshelves,
tables): it may reuse this layout later with its own look.

## Decisions so far (Eric, 2026-12-25)

- **One layout, two kinds of run:** a **Garrisoned** fort (somebody holds it) and a **Collapsed**
  fort (a ruin, overgrown, beasts moved in).
- **Monsters:** existing monsters only. Bandits (the Tomb Robbers), beastmen and undead in the
  garrisoned fort; any existing monster in the collapsed one.
- **Art:** no new art. The **Tomb tile set** (walls and floor), but **none of the tomb decoration**
  (no coffins, sarcophagi, wall niches with bodies). Bones and rubble for decoration.
- **Stairs up**, not down.
- **Name:** "The Keep" (id `keep`).
- **Half and half** garrisoned and collapsed. When the Wizard Tower joins as a third look, it should
  be a little rarer than the other two, so it stays special.
- **Doors:** click to open; opening takes your turn and you stay where you are. You can close an
  open door too (a turn). A monster flag says who can open doors: beastkin and humans yes; undead
  and animals no. Opening is silent for now (Claude's; Eric didn't say).
- **Holders: a mix.** One faction holds the garrisoned keep (most of its monsters, its banners, its
  boss); a rival group or two raid it, and the factions fight. Holders: bandits (Robber Chief),
  goblins (Goblin Warlord, Goblin Necromancer), kobolds with their draken masters (Draken Warlord:
  he already leads a kobold court; picture from drakken_01, Eric's sheet, until there is boss art),
  ratmen (Rat Lord, Fell Wizard, Rat Brute).
- **Boss brawl (Eric's idea, to build after the basics):** a chance that the top floor has both the
  holder's boss and a raider boss, with their courts, already fighting when you get there. Needs:
  the game allows one boss a run now (the way out opens when "the" boss dies), so the way out would
  open when the last of the two falls; the end screen names both. Chance: Eric's.
- **No undead in the keep** for now; they come with the Wizard Tower (a Necromancer).
- **Bosses:** humans and beastkin in the garrisoned keep; animal and monster bosses in the collapsed.
- **No water** (the keep goes up, not down).
- **Floor size:** smaller than the Tombs to start (open rooms, few halls); tune in the level tester.
- **Layout:** square rooms joined by doors and fairly short halls: the opposite of the Tombs.

## Layout (floor-fort.js, built from floor-tomb.js)

The Tombs builder already places square rooms in solid rock and joins them with a corridor network
that never cuts anything off. The fort changes the proportions:

- **Rooms packed close:** 1 square of wall between neighbouring rooms (the Tombs use a wide rock
  gap), so most rooms open straight into each other through a **door in the shared wall**.
- **Short halls** (1 to 4 squares) only where rooms don't touch.
- **Room kinds** (sizes Claude's, to tune by eye):
  - **Great hall:** the biggest room, two rows of pillars (the Tombs' pillared hall).
  - **Rooms:** 5×5 to 8×8, the bulk of the floor.
  - **Tower rooms:** small 3×3 or 4×4 rooms at the floor's corners.
  - **Courtyard** (ground floor only, maybe): one big open room with daylight.
- **Loops:** a few extra doors between neighbouring rooms, so there's more than one way round.
- **Secret doors:** fewer than the Tombs; the secret shortcuts stay.

**Collapsed forts:** the same layout, then broken:
- Some walls between rooms are knocked down into **rubble**, merging rooms.
- **Collapsed sections:** a few rooms or halls half-filled with impassable rubble heaps.
- **Doors** mostly gone (open doorways), a few left hanging.
- **Sky gaps** where the roof fell in: patches of daylight (the light system's daylight, like the
  entrance), with grass in them (the grass decoration from the water's edge).
- More bones and rubble scattered about.

## Doors (new; the only new mechanic)

The game has only secret doors now. Real doors would make the stealth rules more interesting: a
closed door blocks sight, so you can't see into a room until you open it, and shutting one behind
you breaks line of sight. Claude's proposal, **for Eric to decide**:

- **Closed door:** blocks movement and sight. Walking into it opens it (a turn) and leaves you in
  the doorway... or opens it and you stay put? (Eric)
- **Open door:** walkable, see-through. Can you close it again (a turn, a button)? (Eric)
- **Monsters** open doors (people and beastmen); animals and slimes can't? (Eric)
- **Noise:** opening a door makes a little noise? (Eric)
- **Wood:** burns (fire, oil) and can be smashed like a barrel (HP Eric's).
- **Locked doors:** none for now (keys already exist for chests; later, maybe).
- **Picture:** none yet: a stand-in drawn from the tomb floor and wall colours until there's art
  (PixelLab after 2027-01-02, or Eric's).

## Stairs up

- Each floor's exit is **stairs up** (new terrain, the `descend` action under a new name; the HUD
  and log say "climb"). The way you came in is **stairs down**, looks only (as stairs-up is now).
- Floor counting stays the same ("Floor 2 of 3"). The boss is on the top floor.
- Stairs-up picture: none in the Tomb set. Stand-in until there's art.

## Monsters (existing only)

All weights and numbers below are Eric's to set; the lists are Claude's suggestions.

**Garrisoned fort: who holds it this run?** Claude suggests one holder per run (like the Tombs'
flooded or dry), with a few strays from the other lists:
- **Bandits:** the Tomb Robbers (all 12 kinds) and the Robber Chief.
- **Goblins:** goblins, drummers, torchbearers, slingers, wolf riders; the Goblin Warlord.
- **Kobolds:** all the kobold kinds; a kobold boss.
- **Draken:** draken; the Draken Warlord.
- Everywhere: rats, bats, giant spiders; the odd ogre or troll.
- The holder's **banners** hang in its rooms (the goblin, kobold, draken and ratling banners exist).

**Collapsed fort:** wolves, bears, giant spiders and spiderlings, rats, bats, slimes, the odd troll,
ogre or basilisk; goblin and kobold scavengers.
- Bosses: Bear, Troll, Ogre, Brood Mother, Basilisk, the drakes (a drake nesting in the ruin)?

**Bosses (garrisoned):** Robber Chief, Goblin Warlord, Draken Warlord, Crypt Lord, Ogre, Troll?
Which of these, and their weights: Eric.

## Decoration

- Bones and rubble scattered (the bone scatter already works per dungeon).
- Braziers (the plain one, not the tombs' bowl brazier), barrels, crates, chests, junk piles.
- Banners of whoever holds the fort.
- No coffins, sarcophagi, niches, gargoyle statues.

## Release work (2027-01-20)

- A new daily era from 2027-01-20 with `"debut": "fort"` (config.json); unreleased until then
  (preview only). The server needs no redeploy unless core/daily.js changes.
- The "new dungeon" card text (the dungeon's `release` block), for Eric to approve.
- Lore: story text for forts (lore.json kinds).
- `node tools/check_live.mjs` before every push (the live dungeons must not change).

## Order of work (Claude's)

**Step 1 done (2026-12-25, v0.20.6, unreleased):** dungeons/keep.json, game/floor-keep.js (split-the-
outline rooms, doorways, short passages, great hall, corner towers, a few solid rooms). Tomb walls
(art/sprites/walls/tomb.png from tile_tomb_walls.png via make_mockup_walls.py tomb) and floor
(floor.tomb_01..14 from tile_tomb_01.png). Stairs up (terrain stairs-climb: the button and log say
Climb) and stairs-arrived (the way you came), stand-in pictures. Monsters, bosses, homes: stand-ins
copied from the other dungeons. Story name still a cave one (lore.json kinds.keep: step 5).

1. **Layout** with the Tomb tiles: rooms, doors as open doorways first, stairs up. Eric looks.
2. **Doors** (the mechanic) once Eric has answered the door questions.
3. **Collapsed** variant: knocked-down walls, rubble heaps, sky gaps, grass.
4. **Monsters and bosses** from Eric's lists and weights; `node tools/check_bosses.mjs fort`.
5. **Decoration, lore, the release card**, the daily era. Test in Edge; check_live; push.

## Open questions for Eric

1. **Name:** "The Outer Keep"? "The Old Fort"? (Dungeon id `fort` or `keep`.)
2. **Garrisoned vs Collapsed:** how often each? (Claude: half and half.)
3. **Holders:** one holder per garrisoned run (bandits, goblins, kobolds, draken)?
   Which ones?
4. **Doors:** the questions in the Doors section.
5. **Bosses** for each kind of run, and weights.
6. **Water:** none (Claude), or rain puddles in collapsed forts?
7. **Floor size:** like the Tombs (Claude), smaller, or bigger?
