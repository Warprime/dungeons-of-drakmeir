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

## Balance pass 2: General perks always on offer (Eric, 2026-12-31)

Eric: Giant Killer is too limiting (it does nothing on the way to a Troll or Obelisk boss). Measured over
30 standard runs a dungeon, share of monster HP each slayer applies to (Caves / Mines / Sewers / Tombs /
Keep): Beast Slayer 49/28/32/15/30%, Beastkin Bane 45/67/42/0/53%, Undead Bane 0/0/19/59/0%, Bandit
Bane 0/0/0/24/11%, Giant Killer 2/1/1/0/1% (the boss about 1 run in 3 in the Caves, fewer elsewhere).
Champions, uniques and bosses: 16-27% of monster HP in every dungeon. Water: Keep none, Tombs 29
squares a floor, Sewers 116. Scrolls: 1-1.6 a run.

- **Every General perk is always on offer** (Eric's idea): the level-up card shows the 3 class perks
  (rerolls change only these) and a "General perks (N)" button listing every General perk not taken
  yet (level-ui.js; progression.js generalPerks). The player picks the slayer that fits the dungeon.
- **General perks have one rank:** Tough +8 HP, Pack Mule +3 slots, the Banes and Beast Slayer +2 (Eric:
  kept at +2, the player knows it will be useful), Water Walker, Treasure Hunter, Survivor as before.
- **Giant Killer:** +3 damage against bosses, uniques and champions (combat.js slayerBonus).
- **Books teach class perks only** (General ones are always on offer).
- **Scholar:** one rank, 50% a scroll isn't used up.
- **Escape Artist is folded into Trap Expert rank 2** (break free of webs, nets and traps in half the
  turns; it replaces "traps hold you half as long"). The old perk stays in the data, retired.
- Save version 24 (offers and books differ).

Checked: offers have no General cards; the General list shrinks as you take them; a General perk can't be
taken twice; Tough adds 8; Giant Killer +3 on champions and bosses only (sling 2.5 -> 5.5); Trap Expert
rank 2 gives Escape Artist; books exclude General and retired perks; the card and list on phone and
desktop in Edge; check_bosses all five, check_reach 30 days, sandbox; bots play whole runs.

Later the same day (Eric): **Long Shot is one rank** (a phone shows 3-6 squares ahead; a second rank
reached off the screen). The reroll button reads "Reroll Perks: 5 gold". **Throw your torch** (Pack
quick menu, the torch row: Throw; throw-weapon.js throwTorch): flies like a flask, no damage, lands
still burning (at a creature's feet if it hits one) and lights oil, webs or gas there; water puts it
out. **A torchbearer's dropped torch lights oil** it falls on (hazards.js dropCarriedLight). Thrown
things fly slower and in a low arc (visuals fx.throw) so they can be seen.

**Aiming display** (Eric, 2026-12-31: players missed the dotted path and read the orange squares as
the landing spot). The way there is a dotted line of small dots from you to where it lands, straight for
shots and zaps and a low arc for throws (the arc the throw flies), not square to square. A pulsing ring
and crosshair marks the landing square. What it covers is one shape: a light tint with a dashed edge in
the effect's colour (fire orange, oil brown, frost blue, a rock's listeners grey). A banner across the
top says what you're doing and how to finish ("Throw Oil Flask: tap the target again, or Throw below";
on PC click again or Enter, Esc cancels). Once a target is picked, the first action button becomes
Throw / Fire / Zap (the fourth is Cancel). renderer.js drawAim, game-screen.js aim-banner, visuals aim.

**Walking into a monster with a sling, bow or crossbow in hand shoots it** when there's no melee weapon
in the pack to draw (game.js shootsInstead). Eric's Ranger death (Shaft Seven daily, 2026-12-31): the
last ten blows were fists for 1-2; replayed with the same moves it ends on 24/30 HP. **The walk preview
is a dotted line** through the squares, with a box and an X where you stop (renderer.js drawPreview).
Still open (Eric): if the Ranger is still weak, a bow, a magic sling or a Healing Potion in the kit.

## Balance pass 3: kits, the light slot, bows (Eric, 2026-12-31)

After the first four-class bot runs (240 runs a class; medium bot wins: Warrior 28%, Ranger 4%, Rogue
3%, Mage 1%; the last three mostly died on floor 1 with half the Warrior's starting damage):
- **The light has its own slot** (Eric's "magic third hand": you set it down to fight and pick it up
  after). A torch or lantern never takes a hand, so a shield, a second weapon or a bow keeps the light.
  The torch-for-shield swap is gone; you can still put the light away to go dark.
- **Kits:** Warrior short sword + shield (held now) + torch; Rogue short sword + dagger in the off hand
  (no perk: the sword bleeds, the dagger makes sneak hits x3) + cloth padding + torch; Mage Wand of
  Fire +2 (5 charges, recharging to 5) + Ring of Mana + torch; Ranger Sling +1 (3-4) + cloth padding +
  torch + Healing Potion. Kit entries can be 'id+N'.
- **Bow 4-6** (was 3-5) and **crossbow 7-10** (was 6-9), so they beat a magic sling (3-4) by enough to
  be worth arrows and a second hand.

## Balance pass 4: the Mage and the off hand (Eric, 2026-12-31)

Second bot runs (120 runs a class, Caves + Mines): medium wins Warrior 31%, Rogue 24%, Ranger 9%,
Mage 0% (the bot never zaps, so no Mage data). Why the Warrior wins: a short sword does 3-5 plus bleed
(about 10 on the first hit against anything living, a goblin in one swing), every turn, with nothing to
run out; the Rogue's second blade is the same idea. The Mage ran dry after its charges and punched for
1-2; in torchlit caves the Ranger gets 1-2 shots before a monster is next to it; and neither has
anything for the off hand. Eric: "Anything that is stuck with charges is no good." Not class-locked:
anyone can find and use anything; an item leans toward a class by what it works with (zaps, shots).

**Recharging (done): only the Ring of Mana.** Wands and staffs no longer recharge by themselves, for
anyone (it was 1 charge per 60 turns in hand, and waiting is free, so really unlimited for the
patient). The Ring of Mana recharges the ones in your hands: 1 charge every 15 steps walked (steps,
not turns: waiting does nothing). Mana Charge: 12, then 9 steps. The ring is the Mage's alone: it is
never found (jewelry.json kitOnly), or anyone would charge like a Mage. A wand anyone else finds is
its charges, used up like potions (about one wand a run for a non-Mage). Bot floors take a median
of about 190 turns with about 85 steps, so about 5-6 charges a floor, against 3-4 before.

**Staffs hit in melee (built).** A staff held in both hands is also a blunt weapon up close: 3-5
(below a mace's 4-6, since it is also a wand), knockback like a mace (only into hazards or walls),
attack noise 4; its upgrade adds charges, not melee damage (magic.json melee, equipment.js).
Loot only; the Mage keeps its wand kit.

**Foci (built, Eric 2026-12-31):** one-handed, off hand only (foci.json; a shield's place), art
sliced from loot/keys.png. Known on sight, never cursed or upgraded, one of each a run. Loot
{group: 'foci', weight 9} in every dungeon, like rings and amulets: about 0.8 a standard run on the
floors, plus chests and drops (it thins the rest of the loot a little: rings on floors 0.55 -> 0.35).
They work through jewelry.js (a held focus adds its effects like a ring). Most work with zaps and
shots, so they suit the Mage (wand + focus) and the sling Ranger; a Warrior gives up the shield. A
bow or crossbow (two hands) can't pair with one.
- Scrying Orb (crystal ball): sense creatures within 6 squares, drawn as a faint purple ring where
  they are and named on hover (Eric: only that, it's already better than Darkvision or a torch).
- Warding Crest (jeweled insignia): a magic shield that soaks up to 3 damage before your health and
  fills again after 10 turns without a hit; shown as "+3" after Health on the bar.
- Cat Idol: once a floor, a blow that would kill you leaves you at 1 health.
- Hex Doll (voodoo doll): zaps and shots make living targets bleed like a sword (2 a turn, 3 turns).
- Bone Talisman: zaps and shots knock the target back a square, into a hazard if there is one, else
  onto open floor (a mace only pushes into hazards; this one makes room).
- Snare Fetish (witch fetish): a creature a zap or shot hits is held a turn (bosses too, like frost).
- Arcane Skull: shots go through the first creature and hit a second in line (a weaker crossbow;
  Eric swapped it with the Ember Stone's first idea).
- Hourglass: 1 zap in 3 uses no charge. (Arrows were dropped from it: a bow or crossbow can't hold a
  focus, and slings never run out.)
- Chain Rune (rune stone): a zap also strikes one creature next to its target for half.
- Ember Stone (cracked lava stone): a zap kill gives that wand or staff a charge back (Eric: fire
  already lights things, and it made no sense with frost).
The black key on the sheet is kept for a possible Shadow Key (opens anything that needs a key); the
sheet's scroll is not used (loot/scrolls.png has better ones).

## Balance pass 5: Magic Missile, wands that differ, throwing knives (Eric, 2027-01-01)

Built, not yet pushed. After playing: the Mage sat in corners waiting for charges ("not fun"), and
the three wands were the same thing in different colours.
- **Wand of Magic Missile**: the Mage's starting wand. Weak, one target, never runs out: 2–3 damage
  (ignores armor like all magic), range 6, an upgrade adds +1 damage. A rare find for anyone
  (weight 1, like a staff). The Mage's kit: Magic Missile, cloth padding, a small torch.
- **The Ring of Mana is gone.** Only the **Mana Charge** perk recharges wands and staffs in your
  hands: a charge every 10 steps (rank 2: every 8). Without it a wand is its charges.
- **Each wand its own thing** (extra hits do half, rounded up):
  - Fire: bursts over the 3×3 round the impact, **you too** if you stand next to the target (the aim
    preview shows it red).
  - Lightning: jumps on to the nearest creature within 2 squares of the last one hit (1 jump).
  - Frost: holds what it hits 2 turns (as before).
- **Staffs**: +1 damage and one step more than their wand (Eric: "both, a little"). Fire 4, a 5×5
  burst; Lightning 4, 2 jumps; Frost 3, holds the target and everything beside it.
- **Chain Rune** now adds a jump to any zap (Magic Missile too), as lightning's own chain does.
- **Throwing Knives** (instead of a blowgun): one hand, thrown one at a time, picked up where they
  land like arrows; a quiver of 6, refilled on the stairs; 2–4 damage, range 5 (Claude's
  suggestion). Silent, as every shot already is. Fletcher doesn't make them. Placeholder art: three
  daggers, until real art is made. The crossbow left as it is.
- Also: walking, searching, picking up or going down while aiming cancels the aim (the "targeting
  snaps far away" bug: R and F sit beside E and D).
- The risen: getting up is their turn (they act from the next one), and they move every other turn
  like the Tombs' zombies (config undeadRising.moveEvery 2; still attack every turn beside you). Not
  Rises Again undead or woken tomb bodies.
- Arcane Knowledge works on what you already carry the moment you get the rank (perk or book).
- The Banes and Giant Killer now add to zaps (every creature a burst or chain hurts) and to a thrown
  Healing Potion hurting the undead; shots, thrown weapons and knives already had them.
