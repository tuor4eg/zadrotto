ALTER TABLE "media_items" ADD COLUMN "legacy_import_code" text;--> statement-breakpoint
ALTER TABLE "media_items" ADD CONSTRAINT "media_items_legacy_import_code_unique" UNIQUE("legacy_import_code");
--> statement-breakpoint
-- One-time helper, scoped to this migration connection.
CREATE OR REPLACE FUNCTION pg_temp.import_media_slug(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $slug$
  SELECT coalesce(nullif(left(trim(both '-' from regexp_replace(
    regexp_replace(normalize((SELECT coalesce(string_agg(coalesce(('{"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i", "й": "i", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya"}'::jsonb) ->> letter, letter), '' ORDER BY position), '')
      FROM regexp_split_to_table(lower(value), '') WITH ORDINALITY AS letters(letter, position)), NFKD), '[̀-ͯ]', '', 'g'),
    '[^a-z0-9]+', '-', 'g')), 48), ''), 'item');
$slug$;
--> statement-breakpoint
-- Keep IDs, provider links and stored cover object keys unchanged.
DO $migration$
DECLARE
  item record;
  next_code text;
  prefix text;
BEGIN
  FOR item IN SELECT id, code, title, media_type FROM media_items
    WHERE code ~ '^import-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[1-9][0-9]*$'
      AND legacy_import_code IS NULL
    ORDER BY id
  LOOP
    prefix := pg_temp.import_media_slug(item.media_type) || '-' || pg_temp.import_media_slug(item.title) || '-';
    LOOP
      next_code := prefix || left(replace(gen_random_uuid()::text, '-', ''), 8);
      EXIT WHEN NOT EXISTS (SELECT 1 FROM media_items WHERE code = next_code OR legacy_import_code = next_code);
    END LOOP;
    UPDATE media_items SET legacy_import_code = item.code, code = next_code WHERE id = item.id;
  END LOOP;
END;
$migration$;
