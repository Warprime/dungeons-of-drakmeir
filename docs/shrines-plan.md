# Shrines and fountains plan (started 2026-12-31)

Rare things fixed to the floor that do something once: fountains and shrines. **Plan only: nothing
goes into the game until there is art** (active and spent looks for each; PixelLab once the credits
reset, or Eric's own).

Eric's view: the game is easy enough already, so these should be interesting choices more than free
power.

## Decisions (Eric, 2026-12-31)

- **How many:** no more than 0-2 per run; a long run gets 1-2. **Never on the first floor.**
- **One use each.** Afterwards the art shows it spent (a dry well, a dark shrine).
- **Detection and Search reveal what a fountain does** (and a shrine whose effect is hidden).
- **Wishing Well** (fountain): 5-50 gold lies at the bottom. This is found gold, like a gold pile, not
  a change to the gold you earn (docs: gold is the score). The amount is rolled with the floor, so
  every daily player finds the same.
- **Murky Fountain:** what it does is unknown until you drink, or until Detection or Search reveals it.
  Its outcome is random.
- **Shrine of Fury:** you hit harder for a while. **No restrictions**: you can still drink potions and
  take the stairs (Eric: blocking them would be annoying).
- **Shrine of Blessing:** lifts the curse from a magical item. Today only rings and amulets can be
  cursed (jewelry.json curses: Jingling, Frail and others; 20% of found jewelry).
- **Weeping Shrine:** random, like the Murky Fountain. Praying gives either a curse or a blessing.
  It must not always curse, or nobody would use it once they knew.

## How it would work (Claude's proposal, to confirm when building)

- Placed with the floor's own dice on their own stream (like the doors), so the daily is the same for
  everyone and nothing else on the floor changes.
- A new terrain kind, one per shrine or fountain plus its spent version: walk into it (or tap it) to
  use it; it takes a turn. Looking at it (inspect) names it and says what it does, unless its effect
  is hidden.
- Hidden effects (Murky Fountain, Weeping Shrine) work like a trap: within Search reach, a Search or
  Detection's spotting roll can reveal what this one will do. The roll is made once per floor, so
  the outcome is already set before anyone looks.
- Timed effects reuse the potion system where one fits (Regeneration, Glowing, Dark Vision);
  Fury needs a new timed "hits harder" effect.
- Never placed in the boss lair, on the stairs or in a doorway; always reachable on foot.
- ASCII glyphs and colours in visuals.json, so it also works in ASCII mode.

## Open questions (Eric)

1. **Murky Fountain outcomes:** which ones, and how likely is each? For example: heal fully,
   Regeneration, Dark Vision, poison.
2. **Weeping Shrine:** what is a "curse" and what is a "blessing"? A timed effect on you (slowed, or
   Frail for the floor; hits harder, or extra armor), or something done to an item (a curse placed on
   a worn ring; an item blessed)? And how likely is each side?
3. **Shrine of Fury:** how much harder, and for how many turns?
4. **Shrine of Blessing with nothing cursed:** it does nothing and stays unused for later? Or does it
   give something small? Should it also say which item it would bless before you use it?
5. **Should a Wishing Well always be one of the 0-2,** or can a run have two of the same kind?
6. **Short and standard runs:** 0-2 (that is, maybe none), and long runs 1-2?
7. **Which dungeons?** All five, or some only in certain places (a well in the Sewers, a shrine in
   the Tombs)?
8. **The other ideas from 2026-12-30** (Clear Fountain, Blood Font, Shrine of Sight, Shrine of Iron,
   Forgotten Idol, Lucky Seam, Rat King's Offering, Hero's Sarcophagus, Glowing Pool): drop them, or
   keep some on a later list?

## Art needed

For each kind: an active look and a spent look, 64px (docs/art-pipeline.md), drawn standing in a
square the way the braziers are. Wishing Well, Murky Fountain, Shrine of Fury, Shrine of Blessing,
Weeping Shrine: 10 pictures.
