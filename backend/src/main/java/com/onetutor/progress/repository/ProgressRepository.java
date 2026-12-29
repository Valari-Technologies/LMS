package com.onetutor.progress.repository;

import com.onetutor.progress.entity.Progress;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ProgressRepository extends JpaRepository<Progress, Long> {
    Optional<Progress> findByStudentIdAndContentId(Long studentId, Long contentId);
    List<Progress> findByStudentIdAndContentIdIn(Long studentId, List<Long> contentIds);
    long countByStudentIdAndContentIdInAndCompletedTrue(Long studentId, List<Long> contentIds);
    Optional<Progress> findFirstByStudentIdOrderByLastAccessedAtDesc(Long studentId);
    List<Progress> findByStudentIdOrderByLastAccessedAtDesc(Long studentId);

    /**
     * Atomic, DB-native upsert guard for a student's first open of a lesson (CP-06).
     * Two near-simultaneous first-access requests (e.g. right after enrolment) can
     * otherwise both miss the SELECT and both try to INSERT, tripping the
     * unique(student_id, content_id) constraint and 500ing one of them; ON CONFLICT
     * DO NOTHING makes the race harmless instead of an error.
     */
    @Modifying
    @Query(value = "INSERT INTO progress (student_id, content_id, progress_percent, video_position, completed, last_accessed_at) " +
                   "VALUES (:studentId, :contentId, 0, 0, false, now()) " +
                   "ON CONFLICT (student_id, content_id) DO NOTHING", nativeQuery = true)
    void insertIfAbsent(@Param("studentId") Long studentId, @Param("contentId") Long contentId);
}
