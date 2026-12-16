package com.onetutor.notes.service;

import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.notes.dto.CreateNoteRequest;
import com.onetutor.notes.dto.NoteResponse;
import com.onetutor.notes.dto.UpdateNoteRequest;
import com.onetutor.notes.entity.VideoNote;
import com.onetutor.notes.repository.VideoNoteRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@Transactional
public class VideoNoteService {

    private final VideoNoteRepository noteRepo;
    private final ContentRepository contentRepo;
    private final EnrollmentService enrollmentService;
    private final TrainerScopeService trainerScopeService;

    @Autowired
    public VideoNoteService(VideoNoteRepository noteRepo,
                            ContentRepository contentRepo,
                            EnrollmentService enrollmentService,
                            TrainerScopeService trainerScopeService) {
        this.noteRepo = noteRepo;
        this.contentRepo = contentRepo;
        this.enrollmentService = enrollmentService;
        this.trainerScopeService = trainerScopeService;
    }

    public VideoNoteService(VideoNoteRepository noteRepo, ContentRepository contentRepo) {
        this(noteRepo, contentRepo, null, null);
    }

    private void assertCanAccessCourseNotes(User user, Long courseId) {
        if (user == null) {
            throw new ForbiddenException("AUTHENTICATION_REQUIRED", "Please log in to access course notes");
        }
        if (user.getRole() == UserRole.admin || user.getRole() == UserRole.super_admin
                || user.getRole() == UserRole.content_creator || user.getRole() == UserRole.readonly_admin) {
            return;
        }
        if (user.getRole() == UserRole.trainer && trainerScopeService != null) {
            trainerScopeService.assertOwnsCourse(user, courseId);
            return;
        }
        if (enrollmentService != null) {
            enrollmentService.assertActiveEnrollment(user, courseId);
        }
    }

    public NoteResponse createNote(Long contentId, CreateNoteRequest req, User user) {
        Content content = contentRepo.findById(contentId)
                .orElseThrow(() -> new NotFoundException("NOT_FOUND", "Content not found with id: " + contentId));

        Course course = content.getSection() != null ? content.getSection().getCourse() : null;
        if (course == null) {
            throw new NotFoundException("NOT_FOUND", "Course not found for content id: " + contentId);
        }
        assertCanAccessCourseNotes(user, course.getId());

        String trimmedText = req.text() != null ? req.text().trim() : null;
        String audioUrl = req.audioUrl() != null && !req.audioUrl().isBlank() ? req.audioUrl().trim() : null;
        String imageUrl = req.imageUrl() != null && !req.imageUrl().isBlank() ? req.imageUrl().trim() : null;
        String fileUrl = req.fileUrl() != null && !req.fileUrl().isBlank() ? req.fileUrl().trim() : null;
        String fileName = req.fileName() != null && !req.fileName().isBlank() ? req.fileName().trim() : null;

        if ((trimmedText == null || trimmedText.isBlank()) && audioUrl == null && imageUrl == null && fileUrl == null) {
            throw new IllegalArgumentException("Note must contain text, voice recording, photo/image, or attached document");
        }

        String noteType = req.noteType();
        if (noteType == null || noteType.isBlank()) {
            int count = 0;
            if (trimmedText != null && !trimmedText.isBlank()) count++;
            if (audioUrl != null) count++;
            if (imageUrl != null) count++;
            if (fileUrl != null) count++;

            if (count > 1) {
                noteType = "mixed";
            } else if (imageUrl != null) {
                noteType = "image";
            } else if (fileUrl != null) {
                noteType = "file";
            } else if (audioUrl != null) {
                noteType = "voice";
            } else {
                noteType = "text";
            }
        }

        VideoNote note = new VideoNote(
                user,
                content,
                course,
                trimmedText,
                req.videoTimestampSeconds(),
                req.videoTimestamp()
        );
        note.setAudioUrl(audioUrl);
        note.setImageUrl(imageUrl);
        note.setFileUrl(fileUrl);
        note.setFileName(fileName);
        note.setNoteType(noteType);

        VideoNote saved = noteRepo.save(note);
        return NoteResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public List<NoteResponse> getNotesByContent(Long contentId, User user) {
        Content content = contentRepo.findById(contentId)
                .orElseThrow(() -> new NotFoundException("NOT_FOUND", "Content not found with id: " + contentId));
        Course course = content.getSection() != null ? content.getSection().getCourse() : null;
        if (course == null) {
            throw new NotFoundException("NOT_FOUND", "Course not found for content id: " + contentId);
        }
        assertCanAccessCourseNotes(user, course.getId());
        return noteRepo.findByUserIdAndContentId(user.getId(), contentId)
                .stream()
                .map(NoteResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<NoteResponse> getNotesByCourse(Long courseId, User user) {
        assertCanAccessCourseNotes(user, courseId);
        return noteRepo.findByUserIdAndCourseId(user.getId(), courseId)
                .stream()
                .map(NoteResponse::from)
                .toList();
    }

    public NoteResponse updateNote(Long noteId, UpdateNoteRequest req, User user) {
        VideoNote note = noteRepo.findById(noteId)
                .orElseThrow(() -> new NotFoundException("NOT_FOUND", "Note not found with id: " + noteId));

        boolean isOwner = note.getUser().getId().equals(user.getId());
        boolean isAdmin = user.getRole() == UserRole.admin || user.getRole() == UserRole.super_admin;
        if (!isOwner && !isAdmin) {
            throw new ForbiddenException("FORBIDDEN", "You do not have permission to edit this note");
        }

        if (req.text() != null) {
            String trimmedText = req.text().trim();
            note.setText(trimmedText.isEmpty() ? null : trimmedText);
        }
        if (req.audioUrl() != null) {
            note.setAudioUrl(req.audioUrl().trim().isEmpty() ? null : req.audioUrl().trim());
        }
        if (req.imageUrl() != null) {
            note.setImageUrl(req.imageUrl().trim().isEmpty() ? null : req.imageUrl().trim());
        }
        if (req.fileUrl() != null) {
            note.setFileUrl(req.fileUrl().trim().isEmpty() ? null : req.fileUrl().trim());
        }
        if (req.fileName() != null) {
            note.setFileName(req.fileName().trim().isEmpty() ? null : req.fileName().trim());
        }

        if ((note.getText() == null || note.getText().isBlank())
                && note.getAudioUrl() == null && note.getImageUrl() == null && note.getFileUrl() == null) {
            throw new IllegalArgumentException("Note must contain text, voice recording, photo/image, or attached document");
        }

        if (req.noteType() != null && !req.noteType().isBlank()) {
            note.setNoteType(req.noteType());
        } else {
            int count = 0;
            if (note.getText() != null && !note.getText().isBlank()) count++;
            if (note.getAudioUrl() != null && !note.getAudioUrl().isBlank()) count++;
            if (note.getImageUrl() != null && !note.getImageUrl().isBlank()) count++;
            if (note.getFileUrl() != null && !note.getFileUrl().isBlank()) count++;

            if (count > 1) note.setNoteType("mixed");
            else if (note.getImageUrl() != null) note.setNoteType("image");
            else if (note.getFileUrl() != null) note.setNoteType("file");
            else if (note.getAudioUrl() != null) note.setNoteType("voice");
            else note.setNoteType("text");
        }

        if (req.videoTimestampSeconds() != null) {
            note.setVideoTimestampSeconds(req.videoTimestampSeconds());
        }
        if (req.videoTimestamp() != null && !req.videoTimestamp().isBlank()) {
            note.setVideoTimestamp(req.videoTimestamp());
        }

        VideoNote updated = noteRepo.save(note);
        return NoteResponse.from(updated);
    }

    public void deleteNote(Long noteId, User user) {
        VideoNote note = noteRepo.findById(noteId)
                .orElseThrow(() -> new NotFoundException("NOT_FOUND", "Note not found with id: " + noteId));

        boolean isOwner = note.getUser().getId().equals(user.getId());
        boolean isAdmin = user.getRole() == UserRole.admin || user.getRole() == UserRole.super_admin;
        if (!isOwner && !isAdmin) {
            throw new ForbiddenException("FORBIDDEN", "You do not have permission to delete this note");
        }

        noteRepo.delete(note);
    }
}
