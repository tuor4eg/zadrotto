# Zadrotto

Respond in Russian unless asked otherwise. Call MediaItem «запись» in all user-facing text,
including tooltips, notifications and activity logs. Avoid «тайтл».

## Workflow

- Work directly by default. Keep changes focused and preserve unrelated work.
- Open only relevant files and skills. Use targeted searches in long documents.
- Read `PROJECT_CONTEXT.md` for product, architecture, data-model decisions or large features.
  For substantial architectural changes, check and update relevant `docs/architecture/`
  documents in the same task, including changes to sources of truth, relationships,
  integrations and background processing.
- Prefer simple, reversible MVP decisions. Avoid speculative abstractions and dependencies.
  Keep integrations, AI, Telegram and visual experiments outside the domain core.

## Project skills

Read the matching `.codex/skills/<name>/SKILL.md` before working in these areas.
Skip unrelated skills.

- `data-boundaries` for schema, queries, persistence, provider snapshot links and reusable
  mapping. Follow its query performance checks and transaction rules.
- `domain-events-achievements` for achievements, domain events, consumers, outbox,
  dispatcher, recovery, achievement backfills and toasts.
- `ai-integrations` for AI providers, credentials, models, scenarios, prompts, endpoints and UI.
- `media-carrier-skins` for carrier covers, frames, placeholders, geometry, fonts, hover,
  rating styles and archive presentation.
- `user-state-modes` for guest/demo/authorized behavior, demo storage, onboarding,
  login prompts, demo import and mode-dependent archive actions.
- `public-archive-ui` for public navigation, shared layout and archive UI consistency.
- `project-structure` for feature boundaries, shared modules and structural refactors.
- `security-audit` for explicit security audits, vulnerability assessments and threat hunts.

## Invariants

- Reuse shared controls and established interaction states, including search icons,
  hover, focus and disabled states. Render wide admin tables as cards on mobile.
- Search human-readable text with `normalizeSearchText` and its SQL counterpart.
  Exempt technical identifiers, email, logins, tokens and secrets.
- Use persisted admin settings for operational switches. Reserve environment variables
  for deployment and bootstrap.
- Run production transfers and backfills through migrations or registered jobs.
  No standalone scripts.
- For `provider_snapshot_links`, lock the target and update links atomically through
  shared helpers on attach, delete and merge. Preserve shared snapshots.

## Verification

- Use the lightest relevant checks. Review the focused diff for documentation-only changes.
  Run project-wide typecheck once after integration when relevant. Repeat checks only
  after affected changes, failures or concrete concerns. Report results briefly.
- Never run `npm run build` without explicit user request or approval. It can freeze VS Code.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
