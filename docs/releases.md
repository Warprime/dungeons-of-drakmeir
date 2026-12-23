# Dungeon releases

Eric 2026-12-23: build up a stock of dungeons and release one **every other Wednesday**, so there is
always more ready when players want it. Everything is built and pushed on the one live version (no
branches); an unreleased dungeon is simply switched off until its date.

## Calendar

| Date (midnight UTC; the evening before in the US) | Dungeon | State |
|---|---|---|
| 2027-01-06 | Tombs | era added (v0.19.91); card text: Claude's draft, Eric to rewrite; server redeployed 2026-12-23 (debut rule live) |
| 2027-01-20 | (next) | |
| 2027-02-03 | | |

## How a release works

- **The date:** `config.json` daily eras. A new era starts on the release date with the longer pool and
  `"debut": "<id>"`. Add it whenever the dungeon is ready; nothing changes for players until the date.
  An era's date can be moved before it starts, never after (past days' leaderboards depend on it).
- **Release day is the new dungeon's daily** (core/daily.js); after that the normal shuffled rotation.
- **Unreleased:** a dungeon in no started era is not in the daily, not in Free Play, and `?dungeon=`
  won't open it, except in **preview** (core/preview.js): always on localhost, and in any other browser
  after one visit with `?preview=<the word>` (Eric has it; only its hash is in config.json release).
  `?preview=off` turns it off. Not security: the game's files are public.
- **The "new dungeon" card** (ui/release-card.js): when the game loads, once per browser (everyone,
  new players too: Eric, it shows the game is still being made), for the newest release, until the
  next one. Its words and the monsters it shows: the dungeon file's `release` block.
- **The server** reads the dungeon list and the eras from the live game, but its copy of
  core/daily.js is bundled: redeploy it once after a change to daily.js (the debut rule: before
  2027-01-06).

## Before every push

`node tools/check_live.mjs`: builds the released dungeons from fixed seeds and compares them with
`tools/live-baseline.json`. If it fails, either the change was meant (a fix, a balance change: say
so, then `--update`), or unreleased work leaked into the live game (fix that first). Remake the
baseline after each push (`--update`). Floors that build differently also change old save codes and
leaderboard replays (config save version).
