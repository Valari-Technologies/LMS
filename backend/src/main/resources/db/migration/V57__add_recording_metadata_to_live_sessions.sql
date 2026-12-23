-- V57: Store live session recording metadata in its own structured column
-- instead of embedding an HTML comment (<!--OT_REC_DATA:...-->) inside description.
ALTER TABLE live_sessions
    ADD COLUMN IF NOT EXISTS recording_metadata TEXT;
