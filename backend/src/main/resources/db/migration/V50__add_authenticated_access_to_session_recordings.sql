ALTER TABLE session_recordings ADD COLUMN cloudinary_public_id VARCHAR(500);
ALTER TABLE session_recordings ADD COLUMN cloudinary_format VARCHAR(20);
ALTER TABLE session_recordings ADD COLUMN access_mode VARCHAR(20) NOT NULL DEFAULT 'public';
