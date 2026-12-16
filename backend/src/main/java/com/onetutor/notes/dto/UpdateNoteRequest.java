package com.onetutor.notes.dto;

import jakarta.validation.constraints.Size;

public record UpdateNoteRequest(
        @Size(max = 10000, message = "Note text must be at most 10000 characters")
        String text,
        String audioUrl,
        String imageUrl,
        String fileUrl,
        String fileName,
        String noteType,
        Double videoTimestampSeconds,
        String videoTimestamp
) {}
