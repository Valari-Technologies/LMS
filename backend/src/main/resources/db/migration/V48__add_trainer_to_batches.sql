-- V48__add_trainer_to_batches.sql
-- Allocate a trainer (users.role = 'trainer') to a batch

ALTER TABLE batches
    ADD COLUMN IF NOT EXISTS trainer_id BIGINT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_batches_trainer ON batches(trainer_id);
