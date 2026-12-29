-- BUG-S18: strip spaces/hyphens from already-stored phone numbers
-- (e.g. "+1 555 010 4477" -> "+15550104477"). Profile save validation now
-- tolerates them on read, but a saved number is stored in this clean form
-- going forward (PhoneNumberValidator.normalize); this one-off cleans up
-- rows that predate that normalization. Only rows that actually contain a
-- space or hyphen are touched.
UPDATE users
SET phone_number = regexp_replace(phone_number, '[\s-]', '', 'g')
WHERE phone_number ~ '[\s-]';
