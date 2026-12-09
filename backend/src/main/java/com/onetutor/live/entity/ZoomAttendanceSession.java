package com.onetutor.live.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/** One individual join->leave pair for a {@link ZoomParticipant} inside a single meeting. */
@Entity
@Table(name = "zoom_attendance_sessions")
@Getter
@Setter
@NoArgsConstructor
public class ZoomAttendanceSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "zoom_participant_id", nullable = false)
    private ZoomParticipant zoomParticipant;

    /** Zoom's own per-join participant UUID; used as the webhook idempotency key. */
    @Column(name = "zoom_join_instance_id", length = 100)
    private String zoomJoinInstanceId;

    @Column(name = "join_time", nullable = false)
    private Instant joinTime;

    @Column(name = "leave_time")
    private Instant leaveTime;

    @Column(name = "duration_seconds")
    private Integer durationSeconds;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ZoomAttendanceSource source = ZoomAttendanceSource.WEBHOOK;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        this.createdAt = Instant.now();
    }
}
