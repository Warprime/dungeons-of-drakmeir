# Replay Check Plan

**Live since 2026-12-17** (game v0.19.30, Worker with migration 0003, the `CHECKER_TOKEN` secret in Cloudflare and in the GitHub repo's Actions secrets). Agreed with Eric on 2026-12-17. This is the "full replay checking" step of docs/leaderboard-plan.md: the server replays every submitted daily run with the game's own code and checks that it really ends where the score says.

## Decisions (Eric, 2026-12-17)
- **The check runs on GitHub Actions** (free for this public repo), not in the Cloudflare Worker. A full 8-floor run (3,485 turns) takes about 3 seconds to replay; the free Worker plan allows 10 ms a request. Actions can also check out the exact game code of the version a run was played on, so a player on an older version is checked fairly.
- **Scores show at once, marked "checking"**, and get a ✓ when the replay agrees.
- **A failed check hides the score but keeps it** for Eric to review (a mismatch could be a game bug, not cheating).
- **Exact maths first:** the few maths calls in the game's logic that browsers may compute differently in the last decimal place (`Math.hypot`, `Math.atan2`, `Math.sin`, `Math.cos`, `**` with a fraction) are replaced with versions built from + − × ÷ and √, which every browser computes identically. Floors change, so the save version goes up.

## Measured (Claude, 2026-12-17)
A simple bot played 4 runs with the real game code (tools/sim style, Node): 333 to 3,485 turns, floors 5 to 8. Every replay matched the original exactly (floor, turn, gold, death). Replay time on Eric's PC: 0.7 to 3.1 s.

## How it works
1. **Submit** (unchanged for the player): the score is stored with `check = 'pending'` and shows on the boards with a "checking" mark.
2. **Checker** (`.github/workflows/check-scores.yml`, every 10 minutes, and on demand from the Actions tab): runs `tools/check-scores.mjs`, which
   - asks the server for pending scores (`GET /drakmeir/admin/pending`, needs the checker token),
   - finds, for each game version, the last commit on `main` whose `app/data/config.json` has that version, and checks it out on the side (git worktree),
   - replays each run with that commit's own game code, to its end,
   - sends the verdicts (`POST /drakmeir/admin/verdicts`): `ok` when the replay ends dead or won on the claimed floor with the claimed gold, `mismatch` when it doesn't, `retry` when that version's code can't be found yet or the checker itself fails (kept pending, retried up to 5 times, then marked `unchecked` and left for review). A version still unknown an hour after the score is a `mismatch`.
3. **Boards** show `ok` rows with ✓, `pending` rows with the checking mark, and never `mismatch` rows. Ranks count only the rows shown.
4. **Review:** `node tools/scores.mjs flagged` (from `server/`, uses Wrangler) lists hidden scores with what the replay found; `... keep <id>` puts one back, `... delete <id>` removes it.

## Security
- The checker token is a long random secret, kept in two places only: the Worker's secrets (`wrangler secret put CHECKER_TOKEN`) and the GitHub repo's Actions secrets (`CHECKER_TOKEN`). It is never in the code or the docs. Eric adds the GitHub one by hand (Settings → Secrets and variables → Actions); Claude gives the steps.
- Admin endpoints answer 404 without the right token.

## Rule this depends on
Every push that changes `app/` bumps `config.json` `version` (the existing stamping rule). The checker trusts that one version number means one set of game code. A push that changes game logic without a bump would make that version's runs fail their check.

## Phases
1. **Exact maths (game):** `app/js/core/exact-math.js`, used in place of the browser maths in game logic. Survey how many floors change; save version bump; release. Tested by replaying runs in Edge, Firefox and Safari's engine (WebKit) through Playwright and comparing with Node.
2. **Server:** migration 0003 (check status, what the replay found, when), the admin endpoints, boards that hide mismatches and say which rows are checked. Tested locally, then deployed. Existing scores start as pending.
3. **Checker:** `tools/check-scores.mjs` and the workflow. Tested locally against a local server (good runs, an edited score, an older version), then on GitHub once Eric adds the secret.
4. **Marks and review:** "checking" / ✓ on the game's boards and on pixelcrowngames.com, `tools/scores.mjs` for review, status and leaderboard-plan updates. Then release.
