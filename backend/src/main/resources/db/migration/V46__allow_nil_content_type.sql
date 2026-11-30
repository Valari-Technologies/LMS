-- V46: Allow NIL content type for media-free curriculum lessons (Live class topics / syllabus only)
DO $$
BEGIN
    ALTER TABLE contents DROP CONSTRAINT IF EXISTS contents_content_type_check;
    ALTER TABLE contents ADD CONSTRAINT contents_content_type_check 
        CHECK (content_type IN ('VIDEO', 'PDF', 'IMAGE', 'DOWNLOAD', 'EXTERNAL_LINK', 'video', 'pdf', 'image', 'link', 'resource', 'NIL', 'nil'));
END $$;
