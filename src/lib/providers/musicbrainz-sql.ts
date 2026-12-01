import "server-only";
import { normalizeSearchText } from "@/lib/search/normalize";
import { getMusicBrainzClient } from "./musicbrainz";
import { validateMusicBrainzId, type MusicBrainzRow, type MusicBrainzArtist, type MusicBrainzAlbum, type MusicBrainzAlbumSummary } from "./musicbrainz-adapter";
async function read<T>(run: (sql: NonNullable<Awaited<ReturnType<typeof getMusicBrainzClient>>["client"]>) => Promise<T>): Promise<T> {
    const connection = await getMusicBrainzClient();
    if (!connection.client)
        throw new Error(`MUSICBRAINZ_${connection.error}`);
    try {
        return await run(connection.client);
    }
    catch (error) {
        if (error instanceof Error && error.message.startsWith("MUSICBRAINZ_"))
            throw error;
        const code = error && typeof error === "object" && "code" in error ? error.code : null;
        throw new Error(code === "57014" || code === "CONNECT_TIMEOUT" || code === "ETIMEDOUT" ? "MUSICBRAINZ_TIMEOUT" : "MUSICBRAINZ_UNAVAILABLE");
    }
}
const albumColumns = "r.*,to_jsonb(r.secondary_types) AS secondary_types,to_jsonb(r.statuses) AS statuses,d.release_mbid,d.release_status,d.release_date,d.track_count,d.medium_count,to_jsonb(d.formats) AS formats,d.cover_release_mbid,d.cover_id::text";
export async function searchMusicBrainzArtists(query: string, limit = 20): Promise<MusicBrainzRow[]> {
    const text = query.trim();
    if (!normalizeSearchText(text) || text.length > 200)
        return [];
    const count = Math.min(20, Math.max(1, Math.floor(limit)));
    return read(async (sql) => {
        // The external read-only catalog intentionally indexes lower(name), rather than the app SQL helper.
        const exact = await sql.unsafe<MusicBrainzRow[]>(`WITH hits AS (SELECT id,2 AS kind FROM public.artists WHERE lower(name)=lower($1) UNION ALL SELECT artist_id,1 FROM public.artist_aliases WHERE lower(name)=lower($1)), dedup AS (SELECT id,max(kind) AS kind FROM hits GROUP BY id) SELECT a.* FROM dedup d JOIN public.artists a ON a.id=d.id ORDER BY d.kind DESC,a.album_count DESC NULLS LAST,a.link_count DESC NULLS LAST,a.id LIMIT $2`, [text, count]);
        if (exact.length >= count || text.length < 3)
            return [...exact];
        const fuzzy = await sql.begin("read only", async (tx) => {
            await tx `SET LOCAL statement_timeout = '3s'`;
            await tx `SET LOCAL pg_trgm.similarity_threshold = 0.5`;
            return tx.unsafe<MusicBrainzRow[]>(`WITH hits AS (SELECT id,similarity(lower(name),lower($1)) AS score FROM public.artists WHERE lower(name) % lower($1) UNION ALL SELECT artist_id,similarity(lower(name),lower($1)) FROM public.artist_aliases WHERE lower(name) % lower($1)), dedup AS (SELECT id,max(score) AS score FROM hits GROUP BY id) SELECT a.*,d.score FROM dedup d JOIN public.artists a ON a.id=d.id ORDER BY d.score DESC,a.album_count DESC NULLS LAST,a.link_count DESC NULLS LAST,a.id LIMIT $2`, [text, count]);
        });
        return [...new Map([...exact, ...fuzzy].map(row => [row.id, row])).values()].slice(0, count);
    });
}
async function canonicalId(id: string, type: "artist" | "release-group") {
    let current = validateMusicBrainzId(id);
    return read(async (sql) => {
        const seen = new Set<string>();
        for (let hop = 0; hop <= 10; hop++) {
            if (seen.has(current))
                throw new Error("MUSICBRAINZ_REDIRECT_CYCLE");
            seen.add(current);
            const [found] = await sql.unsafe(`SELECT id FROM public.${type === "artist" ? "artists" : "release_groups"} WHERE id=$1::uuid`, [current]);
            if (found)
                return current;
            if (hop === 10)
                break;
            const [redirect] = await sql.unsafe(`SELECT new_id FROM public.${type === "artist" ? "artist_redirects" : "release_group_redirects"} WHERE old_id=$1::uuid`, [current]);
            if (!redirect)
                return null;
            current = String(redirect.new_id);
        }
        throw new Error("MUSICBRAINZ_REDIRECT_LIMIT");
    });
}
export function getMusicBrainzCanonicalArtistId(id: string) {
    return canonicalId(id, "artist");
}
/** Dedicated bounded photo-source read; reuse canonical artist redirects without loading albums or members. */
export async function getMusicBrainzArtistPhotoLinks(id: string): Promise<{ id: string; links: { url: unknown }[] } | null> {
    const canonical = await canonicalId(id, "artist");
    if (!canonical) return null;
    return read(async (sql) => {
        const links = await sql<{ url: string }[]>`SELECT url FROM public.artist_links WHERE artist_id=${canonical}::uuid ORDER BY link_type,url LIMIT 100`;
        return { id: canonical, links: [...links] };
    });
}
/** Bounded identity read for name-based portrait discovery; never reads a discography or roster. */
export async function getMusicBrainzArtistPhotoIdentity(id: string): Promise<import("./musicbrainz-photo-identity").MusicBrainzPhotoIdentity | null> {
    const canonical = await canonicalId(id, "artist");
    if (!canonical) return null;
    return read(async sql => {
        const [artist] = await sql<MusicBrainzRow[]>`SELECT id,name,artist_type,begin_date,end_date FROM public.artists WHERE id=${canonical}::uuid`;
        if (!artist || artist.artist_type !== "Person" || typeof artist.name !== "string") return null;
        const aliases = await sql<{ name: string }[]>`SELECT name FROM public.artist_aliases WHERE artist_id=${canonical}::uuid ORDER BY (locale='ru') DESC NULLS LAST,is_primary DESC NULLS LAST,locale,name LIMIT 100`;
        return { id: canonical, names: [artist.name, ...aliases.map(alias => alias.name)],
            birthDate: typeof artist.begin_date === "string" ? artist.begin_date : null,
            deathDate: typeof artist.end_date === "string" ? artist.end_date : null, discogsIds: [] };
    });
}
export async function getMusicBrainzArtist(id: string): Promise<MusicBrainzArtist | null> {
    const canonical = await canonicalId(id, "artist");
    if (!canonical)
        return null;
    return read(async (sql) => {
        const [artist] = await sql<MusicBrainzRow[]> `SELECT * FROM public.artists WHERE id=${canonical}::uuid`;
        const [aliases, genres, links, members] = await Promise.all([
            sql<MusicBrainzRow[]> `SELECT * FROM public.artist_aliases WHERE artist_id=${canonical}::uuid ORDER BY is_primary DESC NULLS LAST,locale,name`,
            sql<MusicBrainzRow[]> `SELECT g.* FROM public.artist_genres x JOIN public.genres g ON g.id=x.genre_id WHERE x.artist_id=${canonical}::uuid ORDER BY g.name`,
            sql<MusicBrainzRow[]> `SELECT link_type,url FROM public.artist_links WHERE artist_id=${canonical}::uuid ORDER BY link_type,url`,
            sql<MusicBrainzRow[]> `SELECT a.id,a.name,a.artist_type,r.relation_type,r.begin_date,r.end_date,r.ended,to_jsonb(r.attributes) AS attributes FROM public.artist_relations r JOIN public.artists a ON a.id=r.source_artist_id WHERE r.target_artist_id=${canonical}::uuid AND r.relation_type='member of band' ORDER BY r.begin_date NULLS LAST,a.name,a.id`,
        ]);
        if (!artist) return null;
        const profileIds = [...new Set([canonical, ...members.map(member => member.id)])];
        const profileRows: MusicBrainzRow[] = [];
        const profileAliases: MusicBrainzRow[] = [];
        for (let offset = 0; offset < profileIds.length; offset += 100) {
            const ids = profileIds.slice(offset, offset + 100);
            const [rows, aliases] = await Promise.all([
                sql<MusicBrainzRow[]>`SELECT * FROM public.artists WHERE id IN ${sql(ids)} ORDER BY id`,
                sql<MusicBrainzRow[]>`SELECT * FROM public.artist_aliases WHERE artist_id IN ${sql(ids)} ORDER BY artist_id,is_primary DESC NULLS LAST,locale,name`,
            ]);
            profileRows.push(...rows);
            profileAliases.push(...aliases);
        }
        const aliasesByArtist = new Map<string, MusicBrainzRow[]>();
        for (const alias of profileAliases) {
            const artistId = String(alias.artist_id);
            const group = aliasesByArtist.get(artistId) ?? [];
            group.push(alias);
            aliasesByArtist.set(artistId, group);
        }
        const creatorProfiles = profileRows.map(profile => ({ ...profile, aliases: aliasesByArtist.get(profile.id) ?? [] }));
        return { ...artist, aliases: [...aliases], genres: [...genres], links: [...links], members: [...members], creatorProfiles };
    });
}
export async function getMusicBrainzAlbum(id: string): Promise<MusicBrainzAlbum | null> {
    const canonical = await canonicalId(id, "release-group");
    if (!canonical)
        return null;
    return read(async (sql) => {
        const [album] = await sql.unsafe<MusicBrainzAlbum[]>(`SELECT ${albumColumns} FROM public.release_groups r LEFT JOIN public.release_group_details d ON d.release_group_id=r.id WHERE r.id=$1::uuid`, [canonical]);
        if (!album)
            return null;
        const [aliases, genres, credits] = await Promise.all([
            sql<MusicBrainzRow[]> `SELECT * FROM public.release_group_aliases WHERE release_group_id=${canonical}::uuid ORDER BY is_primary DESC NULLS LAST,locale,name`,
            sql<MusicBrainzRow[]> `SELECT g.* FROM public.release_group_genres x JOIN public.genres g ON g.id=x.genre_id WHERE x.release_group_id=${canonical}::uuid ORDER BY g.name`,
            sql<MusicBrainzRow[]> `SELECT a.id,a.name,c.position,c.credited_name,c.join_phrase FROM public.release_group_artists c JOIN public.artists a ON a.id=c.artist_id WHERE c.release_group_id=${canonical}::uuid ORDER BY c.position,a.id`,
        ]);
        return { ...album, aliases: [...aliases], genres: [...genres], credits: [...credits] };
    });
}
export type MusicBrainzDiscographyCursor = {
    date: string | null;
    id: string;
};
export async function getMusicBrainzArtistAlbums(id: string, options: {
    cursor?: MusicBrainzDiscographyCursor;
    officialOnly?: boolean;
} = {}) {
    const canonical = await canonicalId(id, "artist");
    if (!canonical)
        return { albums: [], nextCursor: null };
    const cursor = options.cursor;
    if (cursor)
        validateMusicBrainzId(cursor.id);
    return read(async (sql) => {
        const rows = await sql.unsafe<MusicBrainzAlbumSummary[]>(MUSICBRAINZ_ARTIST_ALBUMS_SQL, [canonical, Boolean(cursor), cursor?.date ?? null, cursor?.id ?? canonical, options.officialOnly === true]);
        const albums = rows.slice(0, 50);
        const last = albums.at(-1);
        return { albums, nextCursor: rows.length > 50 && last ? { date: typeof last.first_release_date === "string" ? last.first_release_date : null, id: last.id } : null };
    });
}

/** Shared production query, also used by isolated query-plan tests. */
export const MUSICBRAINZ_ARTIST_ALBUMS_SQL = `WITH artist_groups AS MATERIALIZED (
    SELECT DISTINCT release_group_id FROM public.release_group_artists WHERE artist_id=$1::uuid
) , selected_groups AS MATERIALIZED (
SELECT r.* FROM artist_groups a
JOIN LATERAL (SELECT * FROM public.release_groups rg WHERE rg.id=a.release_group_id
    AND ($5::boolean=false OR (rg.has_official_release IS TRUE
      AND rg.primary_type IN ('Album','EP','Single') AND cardinality(rg.secondary_types)=0))
    AND ($2::boolean=false OR ($3::text IS NULL AND rg.first_release_date IS NULL AND rg.id>$4::uuid)
      OR ($3::text IS NOT NULL AND (rg.first_release_date>$3 OR rg.first_release_date IS NULL OR (rg.first_release_date=$3 AND rg.id>$4::uuid))))
    OFFSET 0) r ON true
ORDER BY r.first_release_date NULLS LAST,r.id LIMIT 51
) SELECT ${albumColumns} FROM selected_groups r
LEFT JOIN public.release_group_details d ON d.release_group_id=r.id
ORDER BY r.first_release_date NULLS LAST,r.id`;
