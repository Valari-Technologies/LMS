-- V56: Allow a live session to target a set of batches instead of exactly one.
-- Used when a trainer schedules a single session for "All Batches" of a course they
-- teach: it must stay scoped to the trainer's own allocated batches, not literally
-- every batch of the course (which may include batches taught by other trainers).
-- live_sessions.batch_id remains NULL for these rows (same as a literal course-wide
-- admin session); the rows in this table are what distinguish "restricted to this set"
-- from "truly course-wide".
CREATE TABLE IF NOT EXISTS live_session_batches (
    session_id BIGINT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
    batch_id BIGINT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, batch_id)
);

CREATE INDEX IF NOT EXISTS idx_live_session_batches_batch ON live_session_batches(batch_id);
