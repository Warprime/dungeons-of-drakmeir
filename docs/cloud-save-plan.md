# Cloud Save Plan

Agreed with Eric on 2026-12-17. This builds concept.md §14's "Phase 2 option: the short code becomes a lookup key on a Pixel Crown server". It runs on the same server as the leaderboards (docs/leaderboard-plan.md).

## Decisions (Eric, 2026-12-17)
- **One short code per run, made automatically.** The first floor save (on reaching floor 2) gets a short code. Every later floor updates the same code, so the player writes down one code for the whole run.
- **Saves last 7 days** after their last update. A finished run (death or win) deletes its save right away.
- **Used everywhere:** the website, GitHub Pages and Rool. On the website, Continue still works on the same device without a short code; the short code moves a run to another device.
- No sign-in, as with the leaderboards.

## How it works
- **Short code:** 8 characters from an alphabet with no look-alikes (no 0/O, 1/I/L), shown as `K7QM-2XPA`. Typing it is forgiving: case, spaces and dashes don't matter.
- **Who can update a save:** the browser that made the code also gets a secret key, which only it stores. The key is needed to update or delete the save, so guessing or knowing someone's code lets you load their run but never overwrite it. The server keeps only a hash of the key.
- **Another device:** loading a short code on a new device continues the run there. That device has no key, so its next floor save makes a new short code, and the menu says so. On the device that made the code, the same code keeps updating, because the key is kept in browser storage with it.
- **The long code stays.** The menu shows the short code first and the long code under it, which also works with no internet. The title's code box accepts either.
- **If the server can't be reached,** nothing breaks: the long code and Continue work as they do today, and the menu says the short code couldn't be updated.

## Server (same Worker as the leaderboards)
- `POST /drakmeir/save`: body `{ code, short?, key? }` (text/plain). With a matching `short` and `key` it updates that save. Otherwise it makes a new short code and key. Answers `{ ok, short, key?, expires }`; the key is only sent when a save is made.
- `GET /drakmeir/save/<short>`: answers `{ ok, code }`, or `not-found` if the code is unknown or expired.
- `POST /drakmeir/save/delete`: body `{ short, key }`. Used when a run ends.
- **Checks:** the code must look like a save code: the `config.save.codePrefix`, a version number, a body, and a checksum that matches. It may be at most 20 KB. A wrong key is refused.
- **Limits** (Claude's numbers, sanity only): a device can make at most 20 new short codes per hour and send 120 saves per hour. Expired saves are deleted by a daily scheduled job, and are treated as missing before then.
- **Privacy:** a save code holds only the run and the character (no personal details). The device is a salted hash of the IP, as for scores. The site's privacy policy needs a sentence about cloud saves (Eric to approve the wording).

## Phases
1. **Server:** the table, the three endpoints, the checks, and the daily clean-up. Tested locally, then deployed.
2. **Game:** uploads on each floor save, the short code in the menu, short codes accepted on the title, and the save deleted when a run ends. Tested in Edge on the website, in the Rool-style sandbox and offline.
3. **Ship:** the version bump, stamping and status entry, coordinated with any other work in progress. Then the privacy policy sentence.
