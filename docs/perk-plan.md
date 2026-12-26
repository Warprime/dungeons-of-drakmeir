# Perk plan: paths and perks (draft for Eric, 2026-12-23)

Eric's design: on each level-up you first pick a path, **Warrior, Rogue or Magic**, then choose 1 of **3 perks** drawn from that path. One of the three may be a **General** perk, never more than one. You can stay in one path or mix (warrior-mage, warrior-rogue...). Perks are **passive only**: no spells, no special attacks. The offer stays seeded (run seed + level + path), so on a daily everyone who picks the same path at the same level sees the same three.

Rules agreed so far:
- Every damage bonus has a condition (a weapon, a target kind, a health level...). No plain "+1 damage".
- Nothing changes how much gold you get (gold is the score).
- **Armor:** every 3 armor stops 1 damage, every hit, for you and monsters alike (armor 10 stops 3). Monster armor is doubled (now 2/4/6) so monsters keep about the same protection as before.
- Some perks have 3 ranks, some are single picks.
- Each perk belongs to one path, with a few exceptions that sit in two (Dual Wielding: Warrior and Rogue; Eric 2026-12-23).

**All numbers below are Claude's proposals**, waiting for Eric's approval. "New system" marks perks that need something the game doesn't do yet.

## Warrior (14)

| Perk | Ranks | What it does |
|---|---|---|
| Tough | 3 | +6 max health per rank. *(unchanged)* |
| Guardian | 3 | With a shield: +1 armor per rank (Eric 2026-12-23: +1 armor should still be worth taking under the new rule). *Replaces Protection.* |
| Armor Training | 2 | +1 armor per piece of armor worn (body, helmet, boots, shield; up to +4); rank 2: +2 per piece (up to +8). |
| Brawler | 3 | No weapon in hand (a shield is fine): +2 melee damage per rank (fists 1–2 become 3–4, 5–6, 7–8; Eric approved). Secret: a thrown rock that hits does 1 damage per rank (rocks do none otherwise). *Replaces Strong.* |
| Piercing Blow | 3 | Melee hits ignore 2 of the target's armor per rank (rank 3 ignores 6, all of any monster's own armor). |
| Berserker | 3 | Below half health: +1 melee damage per rank. |
| Bloodthirsty | 3 | Heal 2 per rank when you kill a living creature (no blood from undead, slimes or constructs). *(now conditional)* |
| Second Wind | 2 | Once per floor, the first time you drop below a quarter of your health: heal a quarter of your max health (rank 2: half). |
| Swordsman | 2 | Your sword's bleeding does +1 damage a turn per rank (2 → 3 → 4 a turn, 3 turns). |
| Axeman | 2 | Rank 1: your axe's cleave does +1 damage to everything it hits. Rank 2: the cleave sweeps every square around you. |
| Dual Wielding | 3 | *(also in Rogue; one perk, the same ranks whichever path offers it)* |
| Maceman | 1 | A monster your mace knocks back loses its next turn (dazed). *As built: maces knock back only into walls, creatures or harmful ground (a slam or push), so the daze comes with those.* |
| Spearmaster | 1 | Holding a spear, you strike the first enemy that steps next to you each turn, for free (set to meet a charge). *New system: a free hit on the monsters' turn.* |
| Fearsome | 2 | Monsters that run when badly hurt (goblins and others with morale) break 25% sooner per rank. |

## Rogue (13)

| Perk | Ranks | What it does |
|---|---|---|
| Dark Vision | 3 | *(unchanged)* see 3 / 4 / 5 squares into the dark. |
| Silent | 3 | *(unchanged)* −1 noise per rank. |
| Sneak Attack | 3 | *(unchanged)* +1 sneak damage per rank (a dagger triples it). |
| Detection | 3 | *(unchanged)* longer Search, better spotting. |
| Dual Wielding | 3 | *(unchanged)* off-hand strikes; rank 2 a free second attack. **Also in Warrior** (one of the exceptions). |
| Knife Fighter | 3 | With a dagger: +1 damage per rank on ordinary hits (not sneak hits). |
| Marksman | 3 | +1 damage per rank with bows, crossbows, slings and thrown rocks. |
| Piercing Shot | 2 | Shots and thrown things ignore 2 armor per rank. |
| Poison Master | 2 | Your melee hits poison living targets: 1 damage a turn for 3 turns (rank 2: 5 turns). Not undead, slimes or the poison-immune. |
| Dodge | 3 | 20% / 30% / 40% chance that a hit on you misses (Eric 2026-12-23). Not in half-plate or full-plate. *New system: a dodge roll.* |
| Shadow Walker | 1 | In darkness, every second step is free (monsters don't get a turn). *New system: free steps.* |
| Shadow | 2 | Your light gives you away less: monsters see you as if your glow were 1 lower per rank (you still see as far). |
| Trap Expert | 2 | Traps you set off do half damage; rank 2: they hold you (nets, snares, bear traps) half as long too. |
| Escape Artist | 1 | Break free of webs, nets and snares in half the turns. |

## Magic (11)

| Perk | Ranks | What it does |
|---|---|---|
| Alchemist | 3 | *(unchanged)* potions work 30% better per rank. |
| Elemental Ward | 3 | Fire, frost and lightning hurt you 25% less per rank. *Replaces Fire Ward.* |
| Wand Mastery | 3 | +1 damage per rank with wands and staffs. |
| Elementalist | 3 | +1 damage per rank from fire you start: a thrown Potion of Flame (each turn a monster stands in it) and Fire Brand (each hit). Not wands or staffs (Wand Mastery), not fire that spreads on its own or that you light with a torch. *As built: the player has no fire bombs, frost or lightning flasks, so this is all it covers for now.* |
| Mana Charge | 2 | Wands and staffs in your hands recharge 20% faster per rank: every 48 turns, then 36, instead of 60 (Eric 2026-12-26; before: rank 1 wands recharged every 40 turns, rank 2 staffs twice as fast). |
| Attunement | 3 | Wands and staffs hold +1 charge per rank. |
| Arcane Knowledge | 2 | Rank 1: on pick-up you sense whether an unknown item is safe or harmful (a drink-harmful potion, a cursed ring or amulet); the name gets "(feels safe)" / "(feels wrong)", and a harmful one shows red (Eric), as does any item whose curse you know. Rank 2: unknown items are fully identified on pick-up, hidden enchantments and curses too. |
| Poison Resistance | 2 | Poison wears off twice as fast; rank 2: you can't be poisoned. (Built this way: poison almost always does 1 a turn, and half of 1 rounds back to 1.) |
| Fire Brand | 1 | Your melee weapon burns: +2 fire damage, sets webs and oil you hit alight, and gives light like a torch (monsters see you sooner). |
| Scholar | 2 | 25% chance per rank that a scroll isn't used up when you read it. |
| Lightbringer | 2 | Your light reaches 1 square farther per rank (you see more; so do they). |

Magic is the thinnest path (11). More ideas welcome.

## General (mixed in, at most 1 per offer) (9)

| Perk | Ranks | What it does |
|---|---|---|
| Pack Mule | 3 | *(unchanged)* +2 pack slots per rank. |
| Water Walker | 1 | In water, every second step is free (like Shadow Walker). |
| Undead Bane | 2 | +2 damage per rank against undead. |
| Beastkin Bane | 2 | +2 damage per rank against goblins, kobolds and ratmen. |
| Bandit Bane | 2 | +2 damage per rank against the robbers (humans). |
| Beast Slayer | 2 | +2 damage per rank against animals and insects (rats, bats, spiders, wolves, bears...). |
| Giant Killer | 2 | +2 damage per rank against giants, constructs and horrors (Troll, Ogre, Obelisk...). |
| Treasure Hunter | 1 | Crates, barrels and piles with something inside get a gold outline when you see them (finding, not more gold). |
| Survivor | 1 | Stairs heal three quarters of your missing health instead of half. |

## Build phases

1. **Armor rule** (v0.19.95, pushed): every 3 armor stops 1; monster armor doubled. Bots (30 seeds × 9 setups each): win rate poor 20→16%, medium 32→26%, pro 27→23%, the extra deaths on the way down. Eric 2026-12-23: keep the harder armor; the armor perks give some back.
2. **The path picker** (v0.19.95, pushed): the level-up card asks Warrior / Rogue / Magic first, then offers 3 from that path (+ at most 1 General). Existing perks re-sorted; Protection and Strong replaced by Guardian and Brawler; Fire Ward becomes Elemental Ward; Bloodthirsty made conditional.
3. **Easy new perks** (v0.19.95, pushed): Armor Training, Piercing Blow/Shot, Berserker, Knife Fighter, Marksman, Swordsman, Axeman, Slayers, Wand Mastery, Attunement, Mana Charge, Poison Resistance, Poison Master, Survivor, Scholar, Lightbringer, Shadow, Trap Expert, Escape Artist, Fearsome, Second Wind.
4. **New systems** (v0.19.95, pushed): Elementalist (fires you start remember it: `burning.byPlayer`), Dodge, free steps (Shadow Walker, Water Walker), Spearmaster's free hit, Maceman's daze, Fire Brand, Arcane Knowledge, Treasure Hunter (crate, barrel and heap loot is now rolled from the square's own seed, so the outline can know; same odds).
5. **Bots** (done 2026-12-23, tools/sim/perk-pick.mjs): the bots pick a path first without seeing its offer (the path whose best open perks fit their gear most: weapon perks only for the weapon held, Guardian only with a shield, no stealth perks, Dodge not in plate), then the best of the 3. Win % (30 seeds, caves/mines/sewers × short/standard/long, averaged): poor 19%, medium 21%, pro 20%; the old peeking picker gave 14/23/21, so picking honestly costs nothing measurable. **Far from the 70–80% medium target**, and pro does no better than poor: the gap isn't perks. Follow-up (2026-12-23): every bot death had no Healing left; a retreat-to-stairs trick made the bots worse (they lose the floor's XP and loot), so it was dropped. What-ifs, medium bot, one setting changed in memory (21% now): Healing 25 instead of 15 → 25%; stairs heal all missing → 23%; promoted monsters not stronger deeper → 29% (long runs 7-33% → 20-33%); start health 45 → 35%; monster damage ×0.75 → 35%. No single change gets near 70-80%: Eric to decide. Packs trick (Eric's strategy: leave big packs alone, hunt weak monsters first, take the stairs when only packs are left): medium 21→22%, pro 20→19%. Over all medium runs, deaths on the way down fell 133→109, but deaths at the boss rose 78→98: the bots live longer but reach the boss with less XP and loot. Kept (it's how a player would play). Boss fights (540 medium+pro runs): bots reach the boss at ~91% health, level 6-7, 0.6-0.9 Healing; losses met a court of 4.9 on average, wins 1.75; against court bosses (Giant Spider 14% won, ratmen 11%, Draken 21%, Blob 12%) most losses never touch the boss; solo bosses go better (Bear 80%, Gloomcrawler 70%, Troll 59%). A boss floor holds a full floor of ordinary monsters plus the boss and court (1.7-2× the monster health of other floors). What-ifs with this bot (21% now): no ordinary monsters on the boss floor 26%; no court 29%; promoted monsters not stronger deeper 33%; monster damage ×0.75 38%; start health 45 40%; **start health 45 + no deeper boost 52%** (long runs 37-50%). 8 of 540 runs stall on the boss floor (no path to the boss: the bot waits). Boss courts 30% smaller (members, champions, Obelisk summons): medium 22%, pro 22% (no real change). Medium deaths on ordinary floors: 24 of 38 had 4+ monsters on it at once; most fights started healthy. Shield swap (v0.19.96) medium 23% / pro 20%; plus zapping when swarmed 23% / 21%: within noise. Narrow-hall lure (Eric's tactic; replaces the old one-step corridor trick): on medium 20% / pro 20%, off 22% / 19%: no help, and a few more boss-floor stalls. Videos of five medium-bot deaths made for Eric (the real game replaying the bot's commands in Edge) to find what the bot does that a player wouldn't.
