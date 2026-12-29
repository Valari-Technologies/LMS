-- CP-12: strip literal HTML-like tags from already-stored display names
-- (e.g. "<i>Meera</i> QA" -> "Meera QA"). Registration/profile DTOs already
-- block this on write going forward via @Pattern validation; this one-off
-- cleans up rows that predate that check. Only rows that actually contain a
-- tag-like sequence are touched.
UPDATE users
SET name = trim(both ' ' from regexp_replace(regexp_replace(name, '<[^>]+>', '', 'g'), '\s+', ' ', 'g'))
WHERE name ~ '<[^>]+>';
