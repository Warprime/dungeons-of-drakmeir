# Starting classes plan (started 2026-12-31)

Today, at every level you pick a path (Warrior, Rogue or Magic), then 1 of 3 perks from it
(progression.json perks; docs/perk-plan.md). Eric: having all three is too chaotic, and picking a
path and then getting three perks that are bad for you is not fun. **New: pick a class once, at the
start of the run.**

## Status (2026-12-31): built, not pushed

All six steps are in, waiting for Eric's OK to push (save version 23):
1. Data: four classes (config.player.classes/kits), perk lists by class (Magic is now Mage), Amulet of
   Protection +1, Ring of Mana (rechargeFaster 0.2, multiplies with Mana Charge), Healing Potion always on
   floor 1 (floors.firstFloorPotion).
2. Class screen after the run length (title-screen.js); the class rides in saves (cl) and replays (k).
3. Offers from your class only; reroll button (perks.reroll; a reroll leaves out the offer it replaces
   while there are enough others).
4. Ranger perks (ranger.js): Long Shot, Point Blank, Fletcher, Hit and Run, Ambush, Steady Aim, Pinning
   Shot.
5. Class on the share line, board rows (game and pixelcrowngames.com) and the server (migration 0005,
   read from the replay). The server needs a deploy + remote migration; until then it just ignores it.
6. Books (books.js): planned from the run seed, on the floor or in a chest, +1 rank while carried,
   shown on the pack's perk list as "(book)". Picture: the Scroll of Enchant's (assign.txt) until art.

## Decisions (Eric, 2026-12-31)

- **Four classes:** Warrior, Rogue, Mage, and a new **Ranger** (the bow and shooting perks).
- **Pick the class when the run starts.** Each level offers 3 perks from your class only.
- **General perks stay:** at most one of the three, as now.
- **Starting kit:** 1 weapon, 1 armor (cloth padding or a shield), and a torch. **No Healing
  Potion** in the kit; instead **floor 1 always has one** somewhere.
- **No class bonuses yet** (extra health, a free perk rank): see how the classes play first.
- **Reroll:** don't like the 3 perks offered? Pay **5 gold** for 3 new ones. Each further reroll costs
  double (10, 20, 40...), and **the price never goes back down during the run** (Eric: it doesn't reset
  at a new level). Gold is the score, so a reroll lowers your score: that is the price.
- **Starting kits:** Warrior: short sword + shield. Rogue: one dagger + cloth padding. Mage: fire wand +
  a new **Ring of Mana**. Ranger: sling + cloth padding. Everyone: a small torch.
- ~~**Amulet of Protection drops from +2 to +1 armor**~~ (undone the same day: see Balance pass 1), the same as the Ring of Protection (Eric: +2 is
  too strong). This changes the item everywhere it is found, not only for the Mage.
- **The name is Mage** (the path was called Magic).
- **Free play gets the class choice too.**

## How it would work (Claude's proposal, to confirm when building)

- **Choosing:** after picking the run length (and daily or free play), a class screen: four cards,
  each with its name, starting kit, and a line on how it plays. The choice is kept with the run.
- **Perk offers:** seeded by run seed + class + level (+ how many rerolls so far), so on a daily,
  players of the same class see the same offers, and the same rerolls.
- **Reroll:** a button under the offer showing its price; greyed out when you can't pay. It costs gold
  and takes no turn.
- **Saves and replays** record the class and the rerolls: **a new save version**, so runs in progress
  when it ships are lost (as with every rule change). The daily changes nothing else.
- **Leaderboards and the end screen** show your class. One board for everyone (no board per class)
  to start with; the server stores the class with each score.
- **The guaranteed Healing Potion** is placed with floor 1's own dice (so every daily player finds it
  in the same place), lying on the floor somewhere you can reach on foot, not in a chest or crate.
- **Hero looks** keep following your gear (sprites.json heroLooks); class looks can come later with
  art.

## Starting kits (Eric, 2026-12-31)

| Class | Weapon | Armor / jewelry |
|---|---|---|
| Warrior | Short sword (3-5) | Shield (in the pack: the torch takes the other hand; Eric 2026-12-31) |
| Rogue | One dagger (1-3) | Cloth padding |
| Ranger | Sling (2-3, reach 5, never runs out of stones) | Cloth padding |
| Mage | Fire wand (3 damage, 3 charges, a charge every 60 turns in hand) | Ring of Mana (new) |

Plus a small torch each. Floor 1 always has a Healing Potion.

**Ring of Mana (new jewelry, Eric's idea):** wands recharge faster, like Mana Charge rank 1 (a charge
every 48 turns instead of 60). Also found in loot. The Mage's starting ring is never cursed; ones found
in the dungeon can be, like any ring (Eric). To settle when building: does it stack with Mana Charge?

## Perks by class

Warrior (14), Rogue and Mage (11) keep their lists. **Ranger takes the shooting perks out of Rogue**,
Marksman and Piercing Shot, so Rogue keeps 12. Like Dual Wielding (Warrior and Rogue), a perk can sit in
two classes: **Detection, Trap Expert and Dark Vision are shared by Rogue and Ranger** (Eric).

Facts the list is built on: shots always hit; shots are never sneak attacks today (melee only); a sling
does only 1 damage to a monster next to you; reach is sling 5, bow 7, crossbow 8 squares; arrows and
bolts never break (always picked up again, unless lost to fire, lava or deep water); the sling never
runs out.

**Ranger list (agreed with Eric 2026-12-31):**

| Perk | Ranks | What it does | Status |
|---|---|---|---|
| Marksman | 3 | (from Rogue) +1 damage per rank with bows, crossbows, slings and thrown rocks | exists |
| Piercing Shot | 2 | (from Rogue) shots ignore 2 armor per rank | exists |
| Long Shot | 2 | +1 range per rank (sling 5 -> 7, bow 7 -> 9, crossbow 8 -> 10). Shown as "range" (Eric) | Eric: yes |
| Point Blank | 3 | Shots at range 1-2 do +1 damage per rank; rank 3 doesn't add damage, it extends the +2 to range 3. **Any rank lifts the sling's 1-damage penalty next to a monster**: full damage + the bonus (Eric: otherwise a sling Ranger with a monster next to them can never get away) | Eric: yes |
| Fletcher | 1 | One arrow or bolt comes back every 30 turns (Eric's starting number). Comes back up to a flat 10 (Eric). Does nothing with a sling | Eric: yes |
| Hit and Run | 1 | **Every** shot that kills makes your next step free (monsters don't get a turn); reuses Shadow Walker's free steps. No limit: easier to understand (Eric) | Eric: yes |
| Ambush | 2 | Shots can be sneak attacks (first hit only, on an asleep, unaware or busy monster). Rank 1: the weapon's max damage; rank 2: double that | Eric: yes |
| Steady Aim | 3 | If you didn't move last turn (shot, searched, waited), shots do +1 damage per rank | Eric: yes |
| Pinning Shot | 2 | A shot that hits stops the monster moving for 1 turn (rank 2: 2); it can still attack if next to you | Eric: yes |
| Detection | 3 | (shared with Rogue) longer Search, better spotting | exists |
| Trap Expert | 2 | (shared with Rogue) traps you set off hurt and hold you less | exists |
| Dark Vision | 3 | (shared with Rogue) see farther into the dark | exists |

Dropped: Hunter (the General perk Beast Slayer already does it), Quick Reload (one weapon only).

## Still to settle when building

- **Ring of Mana:** stacks with Mana Charge?

## Curses (checked 2026-12-31)

They work. 20% of rings and amulets found on the floor or in chests carry a curse (jewelry.json
curses.chance); monster drops are "good" items and almost never cursed. In 100 test runs: 91 rings and
amulets on floors (22 cursed), 97 in chests (17 cursed), 137 carried by monsters (1 cursed), so about
**one cursed piece every 2-3 runs**. A curse works while you wear it but is **never shown** until a
Scroll of Identify or Arcane Knowledge, and putting the item on says nothing. Jingling (+2 noise) and
Brittle can't be felt at all; Frail (-4 max HP) only shows in the health bar. That is why Eric has never
seen one.

## Books (Eric's idea, agreed 2026-12-31; built last, after classes)

A book teaches one rank of a perk from **any** class. It takes an inventory slot.

What makes it easy: perks are already data (player.perks: id -> rank), and every perk works for any
class (progression.js applyPerks adds them up without looking at the path). So a book needs no new perk
code, only "add 1 rank while carried" (or "add 1 rank when read").

Proposal:
- **Carried, not read (Eric):** the rank works while the book is in your pack; drop it and the rank goes.
  Reading it would make it free; the slot it takes is the cost. Named on sight ("Book of Cleave"), no identifying.
- **One rank on top of yours, up to the perk's max:** a book of a perk you have at max does nothing (its
  description says so). Two copies of the same book don't add up.
- **Not every perk:** leave out Pack Mule (a book for more slots that takes a slot; dropping it would
  overflow your pack) and perks that are only worth it with ranks.
- **Level-up offers ignore books:** they count only ranks you learned.
- **How many (Eric):** short run 0-1, medium 0-2, long 1-2. Never on floor 1. The count and
  which floors get one are rolled from the run seed at the start (a per-run count, not a loot-table
  weight), so dailies match. Found on the floor or in a chest, not carried by monsters. Fire burns them, like scrolls in a chest.
- **Art:** a book sprite (until then, the scroll look in another color).

## Balance pass 1 (Eric, 2026-12-31, after playing the Ranger)

Eric: the Ranger is too weak starting out; the sling doesn't do enough and the Ranger has no defensive
perks. Perks by role before this pass (defense / damage / utility): Warrior 5/8/1, Rogue 1-2/4/6,
Mage 3/5/3, Ranger 0-1/6/5, General 1/5/3.

- **Sling: no weakness next to a monster.** It does its normal 2-3 at any distance (pointBlankDamage
  removed from weapons.json). Point Blank is now only +1/+2 close up. Eric: start with this and see; a
  damage raise (2-3 -> 2-4) is the next step if it isn't enough.
- **Dodge** is shared by Rogue and Ranger.
- **Disengage** (new Ranger perk, 2 ranks, Claude's numbers): stepping away from a monster next to you
  is free (nothing else moves), once every 10 turns (5 at rank 2). The step must leave every aware,
  hostile monster that was next to you. ranger.js disengageThreats / disengageStep.
- **Tough** is a General perk (was Warrior only), so every class can take max HP.
- **Armor: the leftover points count.** Still "every 3 armor stops 1", but the points left over are
  that many chances in 3 of stopping 1 more (armor 4 stops 1, and 2 one hit in 3). Average stopped is
  now exactly armor / 3, so every +1 is worth taking. Applies to monster armor too.
- **Amulet of Protection back to +2** (the cut to +1 above is undone; under this rule +2 is what +1 was
  under the old one).
- **Mage**: looked at after the Ranger (empty wands leave it punching for 1-2).

Checked: armor averages 0.33 per point; sling 2.5 at 1, 2 and 4 squares; Disengage free once, then not
for 10 turns; check_bosses all 5 dungeons OK; check_reach 30 days OK; sandbox OK.
