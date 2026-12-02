UPDATE creator_roles SET name = 'Исполнитель', updated_at = now() WHERE code = 'musician';
--> statement-breakpoint
INSERT INTO creator_roles (code, name) VALUES
  ('composer', 'Композитор'),
  ('lyricist', 'Автор текста'),
  ('librettist', 'Либреттист'),
  ('music_writer', 'Автор музыки и текста')
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
-- Mark confirmed work albums for the existing tracklist queue.
UPDATE title_parts AS p SET facts = p.facts || '{"musicBrainzAuthorVersion":null}'::jsonb
FROM musicbrainz_work_releases AS r
WHERE p.media_item_id=r.media_item_id AND p.external_id=r.release_group_mbid::text
  AND NOT r.excluded AND p.type='album' AND p.source_provider='musicbrainz'
  AND NOT (p.facts ? 'musicBrainzAuthorVersion');
--> statement-breakpoint
DROP INDEX title_parts_musicbrainz_pending_idx;
--> statement-breakpoint
CREATE INDEX title_parts_musicbrainz_pending_idx ON title_parts
  (media_item_id, (coalesce(facts->'tracklistError'->>'nextRetryAt','')), id)
  WHERE type='album' AND source_provider='musicbrainz'
    AND (jsonb_typeof(facts->'tracklist') IS DISTINCT FROM 'array'
      OR (facts ? 'musicBrainzAuthorVersion' AND
        (facts->'musicBrainzAuthorVersion' IS DISTINCT FROM '2'::jsonb
          OR facts->>'tracklistReleaseMbid' IS DISTINCT FROM lower(facts->>'releaseMbid'))));
