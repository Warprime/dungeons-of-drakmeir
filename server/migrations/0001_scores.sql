-- One row per submitted run. Boards are read straight from this table (docs/leaderboard-plan.md).
CREATE TABLE scores (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    dungeon       TEXT    NOT NULL,           -- dungeon id, e.g. black-warren
    preset        TEXT    NOT NULL,           -- run length: short / standard / long
    day           TEXT    NOT NULL,           -- UTC day of the daily seed, YYYY-MM-DD
    name          TEXT    NOT NULL,           -- cleaned, checked against the blocked list
    won           INTEGER NOT NULL,           -- 1 = boss slain
    floor         INTEGER NOT NULL,
    gold          INTEGER NOT NULL,
    game_version  TEXT    NOT NULL,           -- from the replay code (e.g. 0.19.21)
    save_version  INTEGER,                    -- config.save.version as the game reported it
    replay        TEXT    NOT NULL,           -- kept for full replay checking later
    replay_hash   TEXT    NOT NULL UNIQUE,    -- hash of device + replay: the same device can't send a run twice
    device        TEXT    NOT NULL,           -- salted hash of the IP, for rate limits; never the IP itself
    created_at    TEXT    NOT NULL            -- ISO time, UTC
);

-- Ranking: win first, then floor, then gold, then whoever got there first (lower id).
CREATE INDEX idx_scores_day ON scores (dungeon, preset, day, won DESC, floor DESC, gold DESC, id);
CREATE INDEX idx_scores_all ON scores (dungeon, preset, won DESC, floor DESC, gold DESC, id);
CREATE INDEX idx_scores_device ON scores (device, created_at);
