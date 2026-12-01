INSERT INTO media_types (code, name, is_publicly_available, is_available_to_guests, enabled_by_default)
VALUES ('music', 'Музыка', false, false, false)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO provider_settings (media_type, provider_code, enabled, title_search_mode, cover_search_enabled, priority)
VALUES ('music', 'musicbrainz', false, 'off', false, 10)
ON CONFLICT (media_type, provider_code) DO NOTHING;
--> statement-breakpoint
ALTER TABLE title_parts ADD COLUMN facts jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint
ALTER TABLE title_parts ADD CONSTRAINT title_parts_facts_check CHECK (jsonb_typeof(facts) = 'object');
--> statement-breakpoint
ALTER TABLE title_parts DROP CONSTRAINT title_parts_type_check;
--> statement-breakpoint
ALTER TABLE title_parts ADD CONSTRAINT title_parts_type_check CHECK (type IN ('season', 'issue', 'volume', 'part', 'album'));
--> statement-breakpoint
INSERT INTO creator_roles (code, name) VALUES ('musician', 'Музыкант') ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
ALTER TABLE provider_creator_bindings DROP CONSTRAINT provider_creator_bindings_values_check;
--> statement-breakpoint
ALTER TABLE provider_creator_bindings ADD CONSTRAINT provider_creator_bindings_values_check CHECK (((provider in ('fantlab','bgg') and external_creator_id ~ '^[1-9][0-9]*$') or (provider = 'igdb' and external_creator_id ~ '^company:[1-9][0-9]*$') or (provider = 'tmdb' and external_creator_id ~ '^(company|network|person):[1-9][0-9]*$') or (provider = 'anilist' and external_creator_id ~ '^(person|studio):[1-9][0-9]*$') or (provider = 'rawg' and external_creator_id ~ '^(developer|publisher):[1-9][0-9]*$') or (provider in ('comic-vine','mangaupdates') and external_creator_id ~ '^(person|publisher):[1-9][0-9]*$') or (provider = 'roblox' and external_creator_id ~ '^(user|group):[1-9][0-9]*$') or (provider = 'musicbrainz' and external_creator_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) and (provider <> 'bgg' or external_creator_name is not null));
--> statement-breakpoint
ALTER TABLE creator_requests DROP CONSTRAINT creator_requests_identity_check;
--> statement-breakpoint
ALTER TABLE creator_requests ADD CONSTRAINT creator_requests_identity_check CHECK (external_creator_id is null or (((provider in ('fantlab','bgg') and external_creator_id ~ '^[1-9][0-9]*$') or (provider = 'igdb' and external_creator_id ~ '^company:[1-9][0-9]*$') or (provider = 'tmdb' and external_creator_id ~ '^(company|network|person):[1-9][0-9]*$') or (provider = 'anilist' and external_creator_id ~ '^(person|studio):[1-9][0-9]*$') or (provider = 'rawg' and external_creator_id ~ '^(developer|publisher):[1-9][0-9]*$') or (provider in ('comic-vine','mangaupdates') and external_creator_id ~ '^(person|publisher):[1-9][0-9]*$') or (provider = 'roblox' and external_creator_id ~ '^(user|group):[1-9][0-9]*$') or (provider = 'musicbrainz' and external_creator_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))));
--> statement-breakpoint
ALTER TABLE provider_creator_exclusions DROP CONSTRAINT provider_creator_exclusions_identity_check;
--> statement-breakpoint
ALTER TABLE provider_creator_exclusions ADD CONSTRAINT provider_creator_exclusions_identity_check CHECK (external_creator_id is null or (((provider in ('fantlab','bgg') and external_creator_id ~ '^[1-9][0-9]*$') or (provider = 'igdb' and external_creator_id ~ '^company:[1-9][0-9]*$') or (provider = 'tmdb' and external_creator_id ~ '^(company|network|person):[1-9][0-9]*$') or (provider = 'anilist' and external_creator_id ~ '^(person|studio):[1-9][0-9]*$') or (provider = 'rawg' and external_creator_id ~ '^(developer|publisher):[1-9][0-9]*$') or (provider in ('comic-vine','mangaupdates') and external_creator_id ~ '^(person|publisher):[1-9][0-9]*$') or (provider = 'roblox' and external_creator_id ~ '^(user|group):[1-9][0-9]*$') or (provider = 'musicbrainz' and external_creator_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))));
