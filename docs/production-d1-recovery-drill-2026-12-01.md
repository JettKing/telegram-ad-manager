# Production D1 recovery drill — 2026-12-01

## Scope

This was a real Cloudflare D1 recovery drill. The production database was exported read-only and restored into a newly created isolated Cloudflare D1. No production D1 write was performed.

- Account: `bf9869d76a7fcbd9f75aefc5f98f3fbb`
- Source database: `tg-ad-manager` (`d9a4ad54-d504-40d6-abd5-a3e978a8ff5a`)
- Export bookmark: `00000f16-00000000-00005133-e937ad6158e1d725aa5db80fc10dc065`
- Export SHA-256: `87f604d15cfcf72fce2aba255a944813a8a429d057ee3d97e3420de63d567329`
- Export size: 739,146 bytes
- Recovery database: `tg-ad-manager-recovery-drill-20261201`
- Recovery database ID: `44b50201-7e6c-444c-902a-5624beddd68b`
- Recovery location: ENAM

## Procedure and result

Cloudflare completed the production export and returned a D1-compatible SQL file. The file was uploaded through the Cloudflare D1 import flow and ingested into the empty recovery database. The import completed successfully with 1,540 SQL statements, 5,784 rows written, 8,137 rows read, 1,411 changes, 59 tables reported by the import job, and a final size of 1,630,208 bytes.

The recovered D1 then passed these checks: 60 non-`sqlite_%` tables and 69 indexes were present; all 13 required application tables were present; `schema_migrations` contained versions `0001`–`0008`; the Cloudflare `d1_migrations` ledger contained `0001_core_foundation.sql` and `0018`–`0024`; and `PRAGMA foreign_key_check` through the Cloudflare D1 raw endpoint returned zero rows. The local cross-check of the exported SQL also passed `PRAGMA integrity_check` with `integrity=ok`.

Key source-versus-recovery row-count samples matched at the snapshot check: `users=2`, `tenants=2`, `workspaces=2`, `workspace_subscriptions=2`, `saas_financial_ledger_entries=0`, `ad_orders=0`, `payment_submissions=0`, `ad_order_refunds=0`, and `publish_tasks=0`. Object counts matched at 60 non-system tables and 69 indexes.

The first D1 query attempt used direct `PRAGMA integrity_check` through the standard query endpoint and was rejected by Cloudflare with `SQLITE_AUTH`; this was a query-permission restriction. The raw endpoint allowed `PRAGMA foreign_key_check`, which returned an empty result. The temporary recovery D1 was deleted after validation and confirmed absent from the account by a subsequent database list query.

This proves an actual production D1 snapshot can be exported, imported into a separate Cloudflare D1, and validated without touching production. It is a recovery drill, not a production failover or production restore.
