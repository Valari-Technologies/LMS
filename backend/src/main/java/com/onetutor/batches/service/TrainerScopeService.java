package com.onetutor.batches.service;

import com.onetutor.batches.entity.Batch;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.Set;

/**
 * Centralizes "does this trainer own that published course/batch" checks so every
 * controller that broadens a read endpoint to TRAINER enforces the same rule:
 * allocated courses and batches only become visible to trainers once published.
 */
@Service
public class TrainerScopeService {

    private final BatchRepository batchRepository;

    public TrainerScopeService(BatchRepository batchRepository) {
        this.batchRepository = batchRepository;
    }

    public boolean isTrainer(User actor) {
        return actor != null && actor.getRole() == UserRole.trainer;
    }

    private boolean isPublishedCourse(Course course) {
        return course != null && course.getStatus() == CourseStatus.published;
    }

    public Set<Long> ownedCourseIds(Long trainerId) {
        return new HashSet<>(batchRepository.findDistinctCourseIdsByTrainerId(trainerId));
    }

    public Set<Long> ownedBatchIds(Long trainerId) {
        Set<Long> ids = new HashSet<>();
        for (Batch b : batchRepository.findByTrainerId(trainerId)) {
            if (isPublishedCourse(b.getCourse())) {
                ids.add(b.getId());
            }
        }
        return ids;
    }

    /** Owned batch IDs restricted to one course, for "schedule for all MY batches of this course" flows. */
    public Set<Long> ownedBatchIdsForCourse(Long trainerId, Long courseId) {
        Set<Long> ids = new HashSet<>();
        for (Batch b : batchRepository.findByCourseIdAndTrainerId(courseId, trainerId)) {
            if (isPublishedCourse(b.getCourse())) {
                ids.add(b.getId());
            }
        }
        return ids;
    }

    public boolean ownsCourse(Long trainerId, Long courseId) {
        return courseId != null && ownedCourseIds(trainerId).contains(courseId);
    }

    public boolean ownsBatch(Batch batch, Long trainerId) {
        return batch != null
                && batch.getTrainer() != null
                && batch.getTrainer().getId().equals(trainerId)
                && isPublishedCourse(batch.getCourse());
    }

    public void assertOwnsCourse(User actor, Long courseId) {
        if (isTrainer(actor) && !ownsCourse(actor.getId(), courseId)) {
            throw new ForbiddenException("NOT_YOUR_COURSE", "You are not allocated to this course");
        }
    }

    public void assertOwnsBatch(User actor, Batch batch) {
        if (isTrainer(actor) && !ownsBatch(batch, actor.getId())) {
            throw new ForbiddenException("NOT_YOUR_BATCH", "You are not allocated to this batch");
        }
    }
}
