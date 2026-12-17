-- Replay checking (docs/replay-check-plan.md): each score is replayed by the checker on GitHub
-- Actions, which reports back through /drakmeir/admin/verdicts.
--   pending    not checked yet (shown on the boards, marked "checking")
--   ok         the replay ends where the score says (shown with a check mark)
--   mismatch   it doesn't (hidden from the boards, kept for review)
--   unchecked  the checker couldn't run it after several tries (shown, unmarked; for review)
--   reviewed   Eric put it back after review (server/tools/scores.mjs keep; shown, unmarked)
ALTER TABLE scores ADD COLUMN check_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE scores ADD COLUMN check_tries  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scores ADD COLUMN checked_at   TEXT;                -- ISO time, UTC
ALTER TABLE scores ADD COLUMN check_note   TEXT;                -- JSON: what the replay found, or why it couldn't run
CREATE INDEX idx_scores_check ON scores (check_status, id);
