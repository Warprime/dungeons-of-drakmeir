-- Turns (Eric 2026-12-23): gold is the main score, turns the tie-breaker (fewer is better), so two
-- players who found the same treasure don't tie. The game sends its turn count; the replay checker's
-- 'ok' verdict replaces it with the replay's own count (admin.js). Scores already checked get theirs
-- from the checker's note (it recorded found.turn). NULL (not known yet) ranks after any number.
ALTER TABLE scores ADD COLUMN turns INTEGER;
UPDATE scores SET turns = CAST(json_extract(check_note, '$.found.turn') AS INTEGER)
  WHERE turns IS NULL AND check_note IS NOT NULL AND json_valid(check_note) AND json_extract(check_note, '$.found.turn') IS NOT NULL;
