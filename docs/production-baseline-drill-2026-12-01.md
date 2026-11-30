# Production pre-0009 baseline drill — 2026-12-01

## Scope

This drill rebuilt the production schema in an isolated Cloudflare D1. Production data was not copied or modified.

- Account: `bf9869d76a7fcbd9f75aefc5f98f3fbb`
- Temporary database: `tg-ad-manager-baseline-drill-20261201`
- Temporary database ID: `7d5255c4-265c-4947-8f72-8a8279352cfc`
- Location: ENAM
- Baseline SQL: `apps/api/production-migrations/baseline/0001_core_foundation.sql`
- Baseline MD5: `f21e34dd108a07364ad6dd8f2b74276c`
- Replay range: repository production migrations `0009` through `0024`

## Procedure

1. Generated the pre-0009 baseline from the read-only production schema inventory, removing objects and columns introduced by migrations 0009–0024.
2. Applied the baseline to the empty D1 through the Cloudflare D1 import API.
3. Applied the repository-owned archive and active migrations 0009–0024 through a second D1 import. D1-managed transaction statements were removed from the drill replay because D1 import owns transaction boundaries.
4. Queried `sqlite_master`, `schema_migrations`, `PRAGMA foreign_key_check`, and key table metadata.

## Results

- Baseline import: complete; 82 SQL statements; 39 baseline tables.
- 0009–0024 replay: complete; 94 SQL statements; final database size 954,368 bytes.
- Final schema: 58 application tables and all expected post-0024 subscription, finance, publishing, operations, invitation, and platform-admin tables.
- `PRAGMA foreign_key_check`: zero rows.
- `schema_migrations`: versions `0001` through `0008` present as the external baseline ledger.
- `workspace_subscriptions`: expected 11 columns, including period dates and `cancel_at_period_end`.
- `ad_order_refunds`: expected disbursement and multi-currency columns after 0018/0019.
- `creative_media`: expected Telegram source and review columns after 0009/0016.

The repeatable local verification command is `pnpm db:baseline:check`, implemented in `scripts/validate-production-baseline.ts`. It replays the checked-in baseline and migrations 0009–0024, compares application object names with the production inventory, checks the key post-0009 columns, verifies that all 69 expected indexes exist, and runs `PRAGMA foreign_key_check`. It passed with 127 application objects, 69 indexes, an empty foreign-key check, and the expected `schema_migrations` versions 0001–0008. The three inventory-only system objects (`_cf_KV`, `d1_migrations`, and `sqlite_sequence`) are intentionally excluded from the application-object comparison.

The temporary D1 was deleted after validation and before this record was committed; a subsequent Cloudflare list query confirmed that the database name no longer exists. This proves the baseline can be imported and the repository chain can be replayed in an isolated D1; it does not yet make the production Wrangler migration directory safe to point at the baseline, because the live database retains a separate Cloudflare `d1_migrations` history.
