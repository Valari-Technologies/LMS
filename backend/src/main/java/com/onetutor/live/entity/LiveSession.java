package com.onetutor.live.entity;

import com.onetutor.courses.entity.Course;
import com.onetutor.sections.entity.Section;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Entity
@Table(name = "live_sessions")
public class LiveSession {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "course_id", nullable = false)
    private Course course;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "batch_id")
    private com.onetutor.batches.entity.Batch batch;

    /**
     * Populated only when a trainer schedules a session for "All Batches" of a course
     * they teach: holds the specific batch IDs it's restricted to (the trainer's own
     * allocated batches), while {@link #batch} stays null. Empty when batch is also null
     * means a literal, unrestricted course-wide session (admin use only).
     */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "live_session_batches", joinColumns = @JoinColumn(name = "session_id"))
    @Column(name = "batch_id")
    private Set<Long> restrictedBatchIds = new HashSet<>();

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "section_id")
    private Section section;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(name = "recording_metadata", columnDefinition = "TEXT")
    private String recordingMetadata;

    @Column(name = "scheduled_at", nullable = false)
    private Instant scheduledAt;

    @Column(name = "end_time")
    private Instant endTime;

    @Column(name = "meeting_url", length = 500)
    private String meetingUrl;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private LiveSessionStatus status = LiveSessionStatus.upcoming;

    @OneToMany(mappedBy = "session", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<SessionRecording> recordings = new ArrayList<>();

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        createdAt = Instant.now();
        updatedAt = Instant.now();
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public Course getCourse() { return course; }
    public void setCourse(Course course) { this.course = course; }
    public com.onetutor.batches.entity.Batch getBatch() { return batch; }
    public void setBatch(com.onetutor.batches.entity.Batch batch) { this.batch = batch; }
    public Set<Long> getRestrictedBatchIds() { return restrictedBatchIds; }
    public void setRestrictedBatchIds(Set<Long> restrictedBatchIds) { this.restrictedBatchIds = restrictedBatchIds != null ? restrictedBatchIds : new HashSet<>(); }

    /** Whether this session is scoped to a single batch or a trainer-restricted set, vs. fully course-wide. */
    public boolean isScoped() {
        return batch != null || !restrictedBatchIds.isEmpty();
    }

    /** Whether a student in the given batch is within this session's targeting scope. */
    public boolean isOpenToBatch(Long studentBatchId) {
        if (batch != null) {
            return studentBatchId != null && studentBatchId.equals(batch.getId());
        }
        if (!restrictedBatchIds.isEmpty()) {
            return studentBatchId != null && restrictedBatchIds.contains(studentBatchId);
        }
        return true;
    }
    public Section getSection() { return section; }
    public void setSection(Section section) { this.section = section; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getRecordingMetadata() { return recordingMetadata; }
    public void setRecordingMetadata(String recordingMetadata) { this.recordingMetadata = recordingMetadata; }
    public Instant getScheduledAt() { return scheduledAt; }
    public void setScheduledAt(Instant scheduledAt) { this.scheduledAt = scheduledAt; }
    public Instant getEndTime() { return endTime; }
    public void setEndTime(Instant endTime) { this.endTime = endTime; }
    public String getMeetingUrl() { return meetingUrl; }
    public void setMeetingUrl(String meetingUrl) { this.meetingUrl = meetingUrl; }
    public LiveSessionStatus getStatus() { return status; }
    public void setStatus(LiveSessionStatus status) { this.status = status; }
    public List<SessionRecording> getRecordings() { return recordings; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
