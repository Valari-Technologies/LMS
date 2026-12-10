-- ============================================================
-- Flyway Migration V54: Remove placeholder/seed data
-- (retriggering deploy after a transient SSH upload failure)
-- ============================================================
-- Earlier migrations (V2, V4, V11, V34) auto-inserted placeholder rows so
-- the app wasn't empty on first run. Now that the site has real content,
-- this migration removes those specific seeded rows. Everything is matched
-- by the exact values/markers set at seed time, so any row an admin has
-- since created with similar-looking data is left untouched.

-- 1. Hero banners: matched by the unique cloudinary_public_id markers set at seed time.
DELETE FROM hero_banners WHERE cloudinary_public_id IN ('seed_banner_1', 'seed_banner_2');

-- 2. Promo banner: matched by its exact seeded title.
DELETE FROM promo_banners WHERE title = 'Build your career with a Personal Plan subscription';

-- 3. Coupons: matched by the exact seeded codes.
DELETE FROM coupons WHERE code IN ('ONETUTOR20', 'LEARN50', 'STUDENT50', 'FLAT500', 'WELCOME10');

-- 4. Categories: "Web Development" / "Data & Analytics" were seeded placeholders.
--    courses.category_id has no ON DELETE action (defaults to RESTRICT), so any
--    course still assigned to these categories is moved to a new "Uncategorized"
--    category first -- the course itself is preserved, only its category changes.
--    (coupons.category_id/coupon_categories already cascade/null out on their own.)
DO $$
DECLARE
    uncategorized_id BIGINT;
    seed_cat_ids BIGINT[];
BEGIN
    SELECT array_agg(id) INTO seed_cat_ids
    FROM categories
    WHERE name IN ('Web Development', 'Data & Analytics');

    IF seed_cat_ids IS NOT NULL AND array_length(seed_cat_ids, 1) > 0 THEN
        IF EXISTS (SELECT 1 FROM courses WHERE category_id = ANY(seed_cat_ids)) THEN
            SELECT id INTO uncategorized_id FROM categories WHERE name = 'Uncategorized';
            IF uncategorized_id IS NULL THEN
                INSERT INTO categories (name, description, status)
                VALUES ('Uncategorized', 'Courses pending a category assignment', 'active')
                RETURNING id INTO uncategorized_id;
            END IF;

            UPDATE courses SET category_id = uncategorized_id WHERE category_id = ANY(seed_cat_ids);
        END IF;

        DELETE FROM categories WHERE id = ANY(seed_cat_ids);
    END IF;
END $$;
