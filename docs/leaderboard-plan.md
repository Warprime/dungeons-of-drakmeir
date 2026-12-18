# Leaderboard Plan

Agreed with Eric on 2026-12-17. This builds concept.md §15. Cloud saves come later, on the same server.

## Decisions (Eric, 2026-12-17)
- **Server:** a Cloudflare Worker with a D1 database at `api.pixelcrowngames.com`. It is not the arcade's Supabase, which pauses when quiet and needs headers the Rool sandbox discourages.
- **Order:** leaderboards first, cloud saves later.
- **Players:** no sign-in. Players type a name when they submit, as in the arcade. Cloud saves will later use short codes (for example `K7Q-M2X`).
- **Anti-cheat:** basic checks when a score arrives, then full replay checking on GitHub Actions (free) every 10 minutes: see docs/replay-check-plan.md. Live since 2026-12-17.
- **Boards:** Yesterday's top 100, Today's top 100, and the All-time top 100, each per dungeon and per run length.
- **Rude names are blocked.** The list is `server/data/blocked-names.json`, and Eric can edit it.
- **The Pixel Crown website shows the boards too.**
- Claude's defaults (Eric can change them): boards mix game versions, since every score records its version and save version and can be filtered later. Test dungeons (`testOnly`) have no boards.

## Ranking (locked 2026-12-12, concept.md §4)
1. A win ranks above any death.
2. Deaths rank by floor reached.
3. Then by gold.
4. On a tie, the earlier score ranks higher.

Only daily-seed runs that were not continued from a save code can be submitted.

## How "today" works
The daily seed is `hashString(dungeonId + ':' + UTC date)` (`app/js/core/rng.js`). The server reads the seed from the replay code and checks it against today's and yesterday's seeds. A match tells it which day the run belongs to. A run started before midnight UTC still counts on the day it started.

## Server checks (Phase 1)
- The body is a `text/plain` POST, so there is no preflight request from the Rool sandbox. The server answers every request with `Access-Control-Allow-Origin: *`.
- The replay code must decode and must show a daily run (`m: 'daily'`) that was not continued (`from: null`).
- The dungeon must exist in `app/data/dungeons/` and must not be `testOnly`. The run length must be in `config.runPresets`.
- The seed must be today's or yesterday's daily seed for that dungeon.
- The floor must be between 1 and the run length's floor count. A win must be on the last floor. Gold must be 0 or more.
- The name is cleaned the way the arcade does it: up to 12 characters, letters, numbers and ` !?._-`, upper case. The server then checks it against the blocked list.
- The same run cannot be sent twice from the same device. Two players whose runs happen to match (it can happen on short daily runs) can both be on the board.
- A device can send at most 10 scores per 5 minutes. The server identifies a device by a salted hash of its IP address and never stores the IP itself.
- Floor, gold and the win are what the game reports. They are checked against limits on arrival, then by replaying the run (docs/replay-check-plan.md).

## Phases (1-4 done 2026-12-17: server v1, game v0.19.22, title screen v0.19.23, website page)
1. **Server.** The Worker, the database tables, the checks and the board reads. It is tested locally with `wrangler dev` before deploying, and Eric approves the deploy.
2. **Game: submit.** After a fresh daily run, the end screen shows a name box and a Submit button, then the run's place and today's top 100 for that dungeon and run length. The server address lives in `config.json` and all wording in `text.json`. If the server can't be reached, the end screen stays as it is today.
3. **Game: view.** A Leaderboards screen on the title screen with three tabs: Yesterday, Today and All time.
4. **Pixel Crown.** A leaderboard page on pixelcrowngames.com that reads the same server: https://pixelcrowngames.com/drakmeir-leaderboards.html (pixel-crown-site repo).
5. **Done.** Cloud saves with short codes (v0.19.27) and full replay checking (v0.19.30).
