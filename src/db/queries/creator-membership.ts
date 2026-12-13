import { sql, type SQLWrapper } from "drizzle-orm";

export function creatorCreditsSql(creatorId: number, roles?: string | number[]) {
  const roleIds = typeof roles === "string"
    ? sql`select id from creator_roles where code = ${roles}`
    : roles?.length ? sql.join(roles.map(id => sql`${id}`), sql`, `) : undefined;
  const direct = sql`select ec.entry_id from entry_creators ec where ec.creator_id = ${creatorId}
    ${roleIds ? sql`and ec.role_id in (${roleIds})` : sql``}`;
  if (typeof roles === "string" && roles !== "writer") return direct;
  const writer = sql`(select id from creator_roles where code = 'writer'
    ${Array.isArray(roles) && roleIds ? sql`and id in (${roleIds})` : sql``})`;
  return sql`${direct}
    union all select p.entry_id from entry_creator_pseudonyms p where p.creator_id=${creatorId} and p.role_id=${writer}
    union all select ec.entry_id from creator_relations cr
      join entry_creators ec on ec.creator_id=cr.source_creator_id and ec.role_id=${writer}
      where cr.target_creator_id=${creatorId} and cr.relation_type='pseudonym_of'
    union all select p.entry_id from creator_relations cr
      join entry_creator_pseudonyms p on p.creator_id=cr.source_creator_id and p.role_id=${writer}
      where cr.target_creator_id=${creatorId} and cr.relation_type='pseudonym_of'`;
}

export function creatorAdaptationsSql(creatorId: number, visibility: SQLWrapper) {
  return sql`select entry_id from entry_sources where creator_id = ${creatorId}
    union all select entry_id from entry_sources where source_entry_id in (
      select media_items.id from media_items join media_types on media_types.code = media_items.media_type
      where ${visibility} and media_items.id in (
        select entry_id from entry_creators where creator_id = ${creatorId}
        union all select entry_id from entry_creator_pseudonyms where creator_id = ${creatorId}
      )
    )`;
}
