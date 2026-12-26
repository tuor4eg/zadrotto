---
name: data-boundaries
description: Use for database schema/query changes, reusable data mapping, persistence rules, or non-trivial nullable/empty-state behavior. Not for routine component rendering.
---

# Data Boundaries Skill

Keep data access, data shaping, and UI rendering separated.

## Rules

- Do not put reusable database queries inside presentational components.
- Put shared queries in feature data modules.
- Map database rows to UI-friendly shapes in one place when needed.
- Extract formatting, parsing, or normalization when it is repeated.
- Keep nullable handling explicit.
- Store ratings as integers and format them for display through a helper.
- Handle empty states deliberately.
- When changing database schema or queries, briefly state whether indexes/constraints are needed for the expected filters, joins, sorting, and uniqueness rules.

## Database query performance

Choose performance verification according to risk; do not spend tokens and time on large
benchmarks for routine changes. For bounded point reads or single-row writes by PK/unique key,
inspect the query, relevant indexes and FK behavior, and run a focused correctness check.
Do not create large synthetic fixtures or run EXPLAIN automatically for such changes. Escalate
only when there is a concrete concern: unindexed access, large relationship fan-out, locking,
N+1 queries, or a reported performance problem.

For queries whose cost grows with data volume (search, lists, aggregates, bulk operations):

- Start with generated SQL, index compatibility, joins/fan-out and pagination/count behavior.
  Reuse existing plans and measurements when the access path is unchanged; an analogous query
  does not need a new scale fixture merely because it serves another provider or media type.
- For a new or materially changed access path, inspect its execution plan. Use
  `EXPLAIN (ANALYZE, BUFFERS)` for safe reads; never execute a mutation just to benchmark it
  against application data. Inspect write plans without execution or use an isolated test DB.
- Build representative-scale fixtures only for a concrete scale risk: an unverified growing
  scan, fan-out, sort, correlated loops/N+1, locking, or a reported performance problem.
  State the risk first, measure only the affected query, and reuse existing fixture setup.
  Use an isolated DB, realistic distributions and `ANALYZE`; never seed application data.
- Report the checked access path, measured scale when applicable, and remaining limits.
  Small local timings alone do not verify scalability. A sequential scan on a tiny table is
  not automatically a defect, and an index alone does not prove efficiency.

## Provider snapshot links

`provider_snapshot_links` uses polymorphic references validated by the server registry in
`src/lib/providers/entities.ts`. Attach, delete and merge must lock the target and change its
snapshot links in the same transaction through the shared helpers. Register new entity types
in code; never accept table names from requests. Direct SQL and new FK cascades bypass this
application-level guarantee: migration/import/delete scripts must explicitly remove or move
links atomically. Do not remove shared provider snapshots when deleting one entity.
