-- Starting classes (Eric 2026-12-31; docs/class-plan.md): the class a run was played with, read from
-- its replay code (k), so it can't be claimed. One board for everyone; the class is shown beside the
-- name. NULL: a run from before classes (0.20.26 and older).
ALTER TABLE scores ADD COLUMN cls TEXT;
