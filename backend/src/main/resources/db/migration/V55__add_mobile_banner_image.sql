-- V55: Optional dedicated mobile/small-screen image for hero banners
ALTER TABLE hero_banners ADD COLUMN IF NOT EXISTS mobile_image_url VARCHAR(1024);
ALTER TABLE hero_banners ADD COLUMN IF NOT EXISTS mobile_cloudinary_public_id VARCHAR(255);
