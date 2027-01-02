# The Deep: mines that dug too deep (plan, started 2027-01-01)

A new dungeon for the release after the Tombs (2027-01-20 slot; the Keep/fort waits for Eric's art).
The miners followed a seam down until it broke into the hollows under the world, and what lived
there came up. Working name "The Deep" (Eric to name it).

## Decisions (Eric, 2027-01-01)

- **Its own dungeon type**, with its own daily slot, release card, bosses and a few new monsters.
- **Layout: mines early, caves deep** (a mix of "the miners broke into caverns" and "they dug too
  deep"): the first floors are mine tunnels, the middle floors are mine tunnels breaking into natural
  caverns, the last floors are caves.
- **Monsters: mostly the Mines' and Caves' own**, plus a few new ones on the theme: giant bugs,
  demons, elder horrors.

## Floors by depth (proposal)

By share of the run, so it works for every length (short 3, standard 5, long 8):

| Part of the run | Layout | Walls | Who lives there |
|---|---|---|---|
| First third | Mine (as the Mines) | Mine timber | Mines roster: kobolds, rats, spiders, goblins |
| Middle third | Mine tunnels opening into cave pockets | see below | both, plus the first bugs |
| Last third + boss | Caves | Cave rock | Caves creatures, bugs, demons and horrors |

Short run: mine, broken mine, cave boss floor. Long: 3 mine, 2-3 broken, 2-3 cave.

**Walls.** A wall style is chosen per dungeon now (render/walls.js `useDungeon`); choosing it per
floor is a small change. One floor in two styles (timber tunnels, raw rock caverns) is real work: the
dual-grid wall pieces would have to join two sheets where they meet. Proposal: the broken-mine floors
use the cave rock everywhere, the mine part keeping its straight cuts, pillars and track; try the
two-style version later if it looks wrong.

**Layout work.** A new generator type that runs the mine builder, then grows cave pockets (the cave
builder on patches of the map) joined to the tunnels; the share of cave grows with depth. Reuses
floor-mine.js and the cave builder; floor-gen.js picks the type per floor.

## New monsters (proposal; names and mechanics ours, numbers to set)

Unused art that fits (Eric's monster sheets; none used yet):

- **Giant bugs** (insects_01, wasps_01):
  - *Stag Beetle* (red or blue stag beetles): armored, charges in a line and knocks you back.
  - *Deep Grub* (the pale larva): weak, comes in swarms, eats bodies; splits? (simple: just many).
  - *Cave Wasps* (wasps_01, a colour per kind): fliers, erratic like bats, a poison sting; a nest home.
- **Hivelings** (hivelings_01/02 and the hiveling camp sheet): an insect-folk tribe with a hive home
  and roles, like goblin camps (warriors, spitters, a winged one, a shaman-like brood tender). The
  deep floors' "people". Bigger job; could be the one big new thing.
- **Demons** (devils_02, demons_01/02):
  - *Imp* (the small red winged devils): flies, throws fire from range, blinks away when hit.
  - *Horned Brute* (demons_02, the axe demon): a heavy fighter; fire doesn't hurt it.
  - Rifts (idea): a glowing crack in the floor that lets out an imp every so many turns until you
    smash it. The "dug too deep" mechanic; optional.
- **Elder horrors** (horrors_01, monsters_03):
  - *The Many-Eyed* (the floating eye): each turn one eye fires: fire, frost, lightning or a stun, at
    random. Slow.
  - *Maw Mass* (the green many-mouthed blob): slow, grabs and holds what is next to it.
  - *Deep Cultist* (the robed tentacle-face figure): a caster that chants horrors stronger.

## Bosses (proposal)

- *The Burning One* (demon_01, the big winged fire demon with the flame sword): the signature boss.
- *The Hungering Dark* (boss_monsters_02, the shadow): drifts through walls, puts out lights.
- *Hive Queen* (hivelings): if the hivelings go in; lays eggs that hatch.
- *Elder Eye* (a bigger Many-Eyed) or *The Maw* (a huge Maw Mass).

## Art not to use / care

Well-known game monsters: name and play them our own way (no copied names or exact powers), e.g. the
floating eye is "the Many-Eyed", not a famous trademarked one; the tentacle-faced figures likewise.

## Order (proposal)

1. Layout: the three floor types, per-floor walls, check_reach on the new dungeon.
2. Roster from the Mines and Caves, then the new monsters one by one (bugs first: simplest).
3. Bosses. 4. Release card, daily era (2027-01-20), server check.

## Open questions for Eric

1. The name.
2. The floors-by-depth table: right split?
3. Which new monsters (hivelings as a full tribe, or only a couple of bugs)? Rifts: yes or no?
4. Bosses: which, and how many?
5. Numbers: Claude proposes them (as for the Tombs), Eric adjusts?

## Eric's answers (2027-01-01)

1. Name: **The Deep**. 2. Floors-by-depth table: yes. 3. Bugs, hivelings, demons and rifts in; the
elder horrors (Many-Eyed, Maw Mass, Deep Cultist, Elder Eye / The Maw) saved for another dungeon.
4. Boss count: see below (no hiveling boss sprite yet, so no Hive Queen for now). 5. Claude proposes the
numbers, Eric adjusts.

Boss count (Claude's proposal): the other dungeons draw from pools of 7-12, many shared (Caves 7, Mines
12, Sewers 7, Tombs 8). The Deep needs 2 new bosses plus about 5 borrowed from the Mines and Caves that
fit "dug too deep" (fire drake, basilisk, brood mother, monstrous gloomcrawler, troll): a pool of 7. New:
The Burning One and The Hungering Dark. A third (Hive Queen, or a giant bug boss) once there's a sprite.

## Progress

- **Phase 1, layout (2027-01-01, v0.20.35):** app/data/dungeons/deep.json (the Mines plus `stages`),
  app/js/game/floor-stages.js (a floor's stage: its overrides and wall style; state.wallStyle drawn by
  map-layer.js), app/js/game/floor-deep.js (generator type "broken": the mine with 3-4 cave pockets,
  radius 5-8, joined by rough passages). Long: 3 mine (timber walls), 2 broken (cave rock), 3 caves (the
  Caves' generator, monsters, features and homes; no secret doors). Checked: check_reach 120 seeds,
  check_bosses deep, check_live unchanged, sandbox.
- **Phase 2a, bugs (2027-01-01, v0.20.36; numbers Claude's, Eric to tune):**
  - *Deep Grub* (insects_01 b4, ASCII u): 4 HP, 1-2, slow (moves every other turn), swarms of 3-5, eats
    bodies. XP 1.
  - *Cave Wasp* (wasps_01 4, ASCII v): 4 HP, 1-3, flies like a bat (erratic 0.35) but not afraid of
    light; the sting poisons 1 a turn for 2 turns. Groups of 2-3. XP 2.
  - *Stag Beetle* (insects_01 a2, ASCII Q): 12 HP, 3-5, armor 2, can't be knocked back. New charge
    (monster-ai.js chargeFrom, monster-turns.js charge): sees you 2-4 squares off in a straight line over
    open ground, rushes up and strikes in the same turn, throws you back a square (into rock: 2 more
    damage instead); 4 turns between charges. Alone. XP 6.
  - Where: grubs and wasps from the broken floors down; Stag Beetles on the cave floors.
  - Checked: charge test (open ground, rock behind, diagonal, no line), pictures in game, 48 long bot
    runs with no errors (about as hard as Mines/Caves for bots), check_live unchanged, sandbox.
- **Phase 2b, demons (2027-01-01, v0.20.37; numbers Claude's, Eric to tune):** a new faction,
  demons (factions.json): they hunt everything living; goblins, kobolds and vermin keep clear, bugs flee,
  the undead and giants fight them.
  - *Imp* (devils_02 c2, ASCII i): 6 HP, 1-3, flies, keeps 3-5 off and throws fire (2-3, range 5) every
    2 turns (new bolt.every; every turn was 17 damage in 6 turns from one), blinks 3+ squares away when you
    get next to it (the Fell Wizard's blink, 4-turn cooldown), fire-proof, no body (smoke). XP 4. Now and
    then on broken floors (1-2), more on cave floors (2-3).
  - *Horned Brute* (demons_02 a, ASCII Y): 24 HP, 5-8, armor 2, large, fire-proof, can't be knocked back,
    frenzy at half health (two steps a turn, as the Rat Brute). Alone, cave floors. XP 20.
  - *Rift* (placeholder picture: the fire vortex from Eric's FX spells_large, ASCII x): a thing to smash.
    12 HP, stone, glows red. Opens when you come within 6 (or hit it); an Imp a turn later, then every 5
    turns while fewer than 2 of its Imps live. Its Imps give no XP. Broken floors (rare) and cave floors.
  - Also: "a/an" now agrees with the word after it in every log line (util/format.js: "An Imp", "an Ogre").
    killLine (monsters.json) for a kill line of its own ("You smash the Rift shut").
  - Checked: imp/brute/goblin tests, rift test (opening, timing, cap, no XP, smashing), pictures in game,
    48 long bot runs with no errors (Imps top killer: 6 of 48), check_reach 60, check_bosses, check_live
    unchanged, sandbox.
- **Phase 3, bosses (2027-01-01, not yet pushed; numbers Claude's, Eric to tune):** pool of 7
  (dungeons/deep.json): Burning One 4, Hungering Dark 4, Basilisk 2, Troll 2, Brood Mother 2, Monstrous
  Gloomcrawler 2, Fire Drake 1. Names: demon syllables (names.json words.demon, "Azhrak, the Burning One"),
  the Hungering Dark by its name alone (Eric: no title after it): a whole name (The Hungering Dark, The Hollow
  Gloom, The Shadow in the Dark, The Soulless One, The Endless Abyss, ...) or The {first} {second} (names.json
  words.shadow, titles.nameOnly; in the story it's "{name}, the shadow from below").
  - *The Burning One* (Eric's demon_01, 2x2, ASCII &): base 22 HP, 4-7, armor 2 (as boss ~40 HP on a short
    run, more deeper), fire-proof, glows. Hellfire: every 5 turns marks where you stand, a turn later a 3x3
    burst of fire (3-6) lands there. Lair (lockIn): one Rift (always) and an Imp, 2 oil patches; the lair's
    Rift closes when it dies (monster-ai.js rift: state.lairBoss). Two Rifts and 1-2 Imps were too hard.
  - *The Hungering Dark* (Eric's boss_monsters_02 b, ASCII W): base 18 HP, 3-6, drifts through rock
    (phase), seen only in good light (0.45), heals 3 per hit (lifeDrain), no body. New darkAura
    (lighting.js): every light within 3 squares of it is 2 glow smaller and half as bright. Lair (chase):
    4 braziers.
  - boss_fights (30 seeds, long, weak/typical/strong): Burning One 13-20 / 73-77 / 90-97% (Basilisk
    17-23 / Gloomcrawler 7-10 for weak); Hungering Dark 50-70 / 93-97 / 100% (Troll 60-70 / 87-90 / 93-100).
    The sim may not feel the Dark's hiding and dimming as a player does: Eric to try it.
  - Checked: rift closing and dark aura tests, both in the browser, 96 bot runs with no errors,
    check_bosses, check_reach 60, check_live unchanged, sandbox.
- **Still to do (phase 4):** the Deep's own lore kind (names and history in lore.json; it borrows the
  Mines' now), release card text, swap the 2027-01-20 era from the Keep to the Deep, server check, a real
  Rift picture (Eric).
- **Release slot:** config.json daily still has the Keep debuting 2027-01-20. Swap it to the Deep
  before then (phase 4); the era can still change because it hasn't started.
