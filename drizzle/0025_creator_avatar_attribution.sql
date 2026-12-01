ALTER TABLE "creators" ADD COLUMN "avatar_attribution" jsonb;
--> statement-breakpoint
ALTER TABLE "creators" DROP CONSTRAINT "creators_avatar_check";
--> statement-breakpoint
ALTER TABLE "creators" ADD CONSTRAINT "creators_avatar_check" CHECK ((
    ("avatar_object_key" is null and "avatar_source" is null and "avatar_content_hash" is null
      and "avatar_source_external_id" is null and "avatar_source_url" is null and "avatar_original_url" is null and "avatar_fetched_at" is null and "avatar_attribution" is null)
    or ("avatar_object_key" is not null and "avatar_source" is not null and "avatar_source" in ('manual','fantlab','igdb','rawg','tmdb','anilist','comic-vine','roblox','musicbrainz')
      and "avatar_content_hash" is not null and "avatar_content_hash" ~ '^[0-9a-f]{64}$'
      and "avatar_object_key" ~ '^avatars/creators/[1-9][0-9]*/[0-9a-f-]{36}[.]webp$'
      and (("avatar_source" = 'manual' and "avatar_source_external_id" is null and "avatar_source_url" is null and "avatar_original_url" is null and "avatar_fetched_at" is null and "avatar_attribution" is null)
        or ("avatar_source" in ('fantlab','igdb','rawg','tmdb','anilist','comic-vine','roblox','musicbrainz') and "avatar_source_external_id" is not null and (("avatar_source" = 'fantlab' and "avatar_source_external_id" ~ '^[1-9][0-9]*$') or ("avatar_source" = 'anilist' and "avatar_source_external_id" ~ '^person:[1-9][0-9]*$') or ("avatar_source" = 'igdb' and "avatar_source_external_id" ~ '^company:[1-9][0-9]*$') or ("avatar_source" = 'tmdb' and "avatar_source_external_id" ~ '^(company|network|person):[1-9][0-9]*$') or ("avatar_source" = 'rawg' and "avatar_source_external_id" ~ '^(developer|publisher):[1-9][0-9]*$') or ("avatar_source" = 'comic-vine' and "avatar_source_external_id" ~ '^(person|publisher):[1-9][0-9]*$') or ("avatar_source" = 'musicbrainz' and "avatar_source_external_id" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') or ("avatar_source" = 'roblox' and "avatar_source_external_id" ~ '^(user|group):[1-9][0-9]*$'))
          and "avatar_source_url" is not null and "avatar_original_url" is not null and "avatar_fetched_at" is not null)))
  ) and "avatar_version" >= 0);
