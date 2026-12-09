package com.onetutor.live.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

@Entity
@Table(name = "zoom_meetings")
@Getter
@Setter
@NoArgsConstructor
public class ZoomMeeting {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false, unique = true)
    private LiveSession session;

    @Column(name = "zoom_meeting_id", nullable = false)
    private Long zoomMeetingId;

    @Column(length = 300)
    private String topic;

    @Column(name = "join_url", length = 1000)
    private String joinUrl;

    @Column(name = "start_url", length = 2000)
    private String startUrl;

    @Column(length = 50)
    private String password;

    @Column(name = "host_email")
    private String hostEmail;

    @Column(name = "host_zoom_user_id", length = 100)
    private String hostZoomUserId;

    @Column(name = "duration_minutes")
    private Integer durationMinutes;

    @Column(name = "zoom_scheduled_start")
    private Instant zoomScheduledStart;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ZoomMeetingStatus status = ZoomMeetingStatus.SCHEDULED;

    @Column(name = "actual_start_time")
    private Instant actualStartTime;

    @Column(name = "actual_end_time")
    private Instant actualEndTime;

    @Column(name = "attendance_finalized", nullable = false)
    private boolean attendanceFinalized = false;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
        this.updatedAt = Instant.now();
    }

    @PreUpdate
    void onUpdate() {
        this.updatedAt = Instant.now();
    }

    /** Actual meeting span in seconds if both timestamps are known, else null. */
    public Long getActualDurationSeconds() {
        if (actualStartTime == null || actualEndTime == null) {
            return null;
        }
        long seconds = actualEndTime.getEpochSecond() - actualStartTime.getEpochSecond();
        return Math.max(seconds, 0);
    }
}
