-- Cloud saves (docs/cloud-save-plan.md): one row per short code, holding the run's latest save code.
CREATE TABLE saves (
    short       TEXT PRIMARY KEY,           -- 8 characters, no look-alikes (rules.json cloudSave.alphabet)
    key_hash    TEXT NOT NULL,              -- SHA-256 of the secret key; only the browser that made the code has the key
    code        TEXT NOT NULL,              -- the long save code (DRK<version>.<body>.<check>)
    device      TEXT NOT NULL,              -- salted hash of the IP that made it, for limits; never the IP itself
    created_at  TEXT NOT NULL,              -- ISO time, UTC
    updated_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL               -- updated_at + keepDays; the daily job deletes expired rows
);
CREATE INDEX idx_saves_expires ON saves (expires_at);

-- Every save write, for the per-device hourly limits (new codes are counted here too, so deleting a
-- save doesn't give the allowance back). The daily job deletes rows older than a day.
CREATE TABLE save_writes (
    device  TEXT NOT NULL,
    at      TEXT NOT NULL,
    created INTEGER NOT NULL DEFAULT 0      -- 1 = this write made a new short code
);
CREATE INDEX idx_save_writes ON save_writes (device, at);
