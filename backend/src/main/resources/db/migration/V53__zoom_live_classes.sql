-- ============================================================
-- Flyway Migration V53: Zoom Live Classes & Real Attendance Tracking
-- Replaces Jitsi (plain meeting_url string) with Zoom-backed meetings,
-- and extends live_session_attendance with server-verified duration
-- tracking instead of the old one-shot "present on page open" write.
-- ============================================================

-- 1. ZoomMeeting: 1:1 with live_sessions
CREATE TABLE IF NOT EXISTS zoom_meetings (
    id                   BIGSERIAL PRIMARY KEY,
    session_id           BIGINT NOT NULL UNIQUE REFERENCES live_sessions(id) ON DELETE CASCADE,
    zoom_meeting_id      BIGINT NOT NULL,
    topic                VARCHAR(300),
    join_url             VARCHAR(1000),
    start_url            VARCHAR(2000),
    password             VARCHAR(50),
    host_email           VARCHAR(255),
    host_zoom_user_id    VARCHAR(100),
    duration_minutes     INTEGER,
    zoom_scheduled_start TIMESTAMP,
    status               VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'STARTED', 'ENDED')),
    actual_start_time    TIMESTAMP,
    actual_end_time      TIMESTAMP,
    attendance_finalized BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMP NOT NULL DEFAULT now(),
    updated_at           TIMESTAMP NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_zoom_meetings_zoom_id ON zoom_meetings(zoom_meeting_id);
CREATE INDEX IF NOT EXISTS idx_zoom_meetings_status ON zoom_meetings(status, attendance_finalized);

-- 2. ZoomParticipant: one resolved identity per meeting
CREATE TABLE IF NOT EXISTS zoom_participants (
    id                      BIGSERIAL PRIMARY KEY,
    zoom_meeting_id         BIGINT NOT NULL REFERENCES zoom_meetings(id) ON DELETE CASCADE,
    student_id              BIGINT REFERENCES users(id) ON DELETE SET NULL,
    registrant_id           VARCHAR(100),
    personal_join_url       VARCHAR(1000),
    zoom_participant_user_id VARCHAR(100),
    participant_email      VARCHAR(255),
    participant_name       VARCHAR(255),
    total_duration_seconds INTEGER NOT NULL DEFAULT 0,
    matched                BOOLEAN NOT NULL DEFAULT FALSE,
    match_method           VARCHAR(20) NOT NULL DEFAULT 'UNMATCHED' CHECK (match_method IN ('REGISTRANT_ID', 'EMAIL', 'MANUAL', 'UNMATCHED')),
    created_at             TIMESTAMP NOT NULL DEFAULT now(),
    updated_at             TIMESTAMP NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_zoom_participant_meeting_student
    ON zoom_participants(zoom_meeting_id, student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_zoom_participants_meeting ON zoom_participants(zoom_meeting_id);
CREATE INDEX IF NOT EXISTS idx_zoom_participants_registrant ON zoom_participants(registrant_id);

-- 3. ZoomAttendanceSession: one row per individual join->leave pair
CREATE TABLE IF NOT EXISTS zoom_attendance_sessions (
    id                      BIGSERIAL PRIMARY KEY,
    zoom_participant_id     BIGINT NOT NULL REFERENCES zoom_participants(id) ON DELETE CASCADE,
    zoom_join_instance_id   VARCHAR(100),
    join_time               TIMESTAMP NOT NULL,
    leave_time              TIMESTAMP,
    duration_seconds        INTEGER,
    source                  VARCHAR(20) NOT NULL DEFAULT 'WEBHOOK' CHECK (source IN ('WEBHOOK', 'REPORT_API')),
    created_at              TIMESTAMP NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_zoom_attendance_join_instance
    ON zoom_attendance_sessions(zoom_join_instance_id) WHERE zoom_join_instance_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_zoom_attendance_participant ON zoom_attendance_sessions(zoom_participant_id);
CREATE INDEX IF NOT EXISTS idx_zoom_attendance_open ON zoom_attendance_sessions(zoom_participant_id, leave_time);

-- 4. Extend live_session_attendance (the "ClassAttendance" record) with
--    server-computed duration/percentage, replacing the old one-shot write.
ALTER TABLE live_session_attendance ADD COLUMN IF NOT EXISTS total_attended_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE live_session_attendance ADD COLUMN IF NOT EXISTS scheduled_duration_seconds INTEGER;
ALTER TABLE live_session_attendance ADD COLUMN IF NOT EXISTS attendance_percentage DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE live_session_attendance ADD COLUMN IF NOT EXISTS attendance_source VARCHAR(20) NOT NULL DEFAULT 'MANUAL' CHECK (attendance_source IN ('MANUAL', 'ZOOM_AUTO'));
ALTER TABLE live_session_attendance ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMP;
