DELETE FROM entry_creator_sources AS source
USING media_item_metadata AS metadata, creator_roles AS role
WHERE source.entry_id = metadata.media_item_id
  AND metadata.source_provider = 'musicbrainz'
  AND metadata.facts @> '{"musicBrainzWork":true}'::jsonb
  AND source.provider = 'musicbrainz'
  AND source.role_id = role.id AND role.code = 'musician'
  AND EXISTS (
    SELECT 1 FROM entry_creators AS author JOIN creator_roles AS author_role ON author_role.id = author.role_id
    WHERE author.entry_id = source.entry_id AND author.creator_id = source.creator_id
      AND author_role.code IN ('composer', 'lyricist', 'librettist', 'music_writer')
  );
--> statement-breakpoint
DELETE FROM entry_creators AS performer
USING media_item_metadata AS metadata, creator_roles AS role
WHERE performer.entry_id = metadata.media_item_id
  AND metadata.source_provider = 'musicbrainz'
  AND metadata.facts @> '{"musicBrainzWork":true}'::jsonb
  AND performer.role_id = role.id AND role.code = 'musician'
  AND NOT performer.is_manual
  AND EXISTS (
    SELECT 1 FROM entry_creators AS author JOIN creator_roles AS author_role ON author_role.id = author.role_id
    WHERE author.entry_id = performer.entry_id AND author.creator_id = performer.creator_id
      AND author_role.code IN ('composer', 'lyricist', 'librettist', 'music_writer')
  )
  AND NOT EXISTS (
    SELECT 1 FROM entry_creator_sources AS source
    WHERE (source.entry_id, source.creator_id, source.role_id) =
      (performer.entry_id, performer.creator_id, performer.role_id)
  );
