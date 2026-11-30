-- V49__add_course_type.sql
-- Primary delivery mode set by admin at course creation: 'live' or 'video'.
-- Defaults existing courses to 'live' to preserve today's live-focused dashboard behavior.

ALTER TABLE courses
    ADD COLUMN IF NOT EXISTS course_type VARCHAR(20) NOT NULL DEFAULT 'live';

ALTER TABLE courses DROP CONSTRAINT IF EXISTS courses_course_type_check;
ALTER TABLE courses ADD CONSTRAINT courses_course_type_check CHECK (course_type IN ('live', 'video'));
