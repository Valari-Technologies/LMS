package com.onetutor.live.entity;

import com.onetutor.users.entity.User;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/**
 * One resolved identity seen inside a Zoom meeting, aggregating total
 * attended duration across every {@link ZoomAttendanceSession} (join/leave
 * pair) belonging to it. Matched to an actual OneTutor student primarily by
 * Zoom's registrant_id (set when the student joined via their personalized
 * OneTutor-issued registration link), falling back to email, or left
 * unmatched for guests/unresolvable identities.
 */
@Entity
@Table(name = "zoom_participants")
@Getter
@Setter
@NoArgsConstructor
public class ZoomParticipant {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "zoom_meeting_id", nullable = false)
    private ZoomMeeting zoomMeeting;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "student_id")
    private User student;

    @Column(name = "registrant_id", length = 100)
    private String registrantId;

    @Column(name = "personal_join_url", length = 1000)
    private String personalJoinUrl;

    @Column(name = "zoom_participant_user_id", length = 100)
    private String zoomParticipantUserId;

    @Column(name = "participant_email")
    private String participantEmail;

    @Column(name = "participant_name")
    private String participantName;

    @Column(name = "total_duration_seconds", nullable = false)
    private int totalDurationSeconds = 0;

    @Column(nullable = false)
    private boolean matched = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "match_method", nullable = false, length = 20)
    private ZoomParticipantMatchMethod matchMethod = ZoomParticipantMatchMethod.UNMATCHED;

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
}
