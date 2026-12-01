# Production migration baseline

## Authority

The production D1 schema is governed by the live schema captured in [`docs/production-schema-inventory.json`](../../docs/production-schema-inventory.json). The inventory contains schema metadata only and no application data.

The production database has two historical ledgers:

- `schema_migrations`: application baseline versions `0001` through `0008`, applied before this repository owned the production migration chain.
- `d1_migrations`: Cloudflare/Wrangler records the external baseline and repository migrations `0018` through `0026`.

The `0001`–`0008` application ledger is the external baseline. The repository must not recreate it by copying `apps/api/migrations`, because production uses different table names and production-specific schema evolution.

## Repository chain

- `archive/0009`–`archive/0017`: reviewed production follow-up migrations.
- `active/0018`–`active/0026`: deployable production migrations.
- `D1_SCHEMA_CONTRACT=production-0026`: selects the current production adapters and active production lifecycle, including USDT/TRC20 scanning.

The active migration directory intentionally begins at `0018` because Cloudflare has already recorded the external baseline and historical production migrations on the live database. A zero-to-production rebuild must first provision the external `0001`–`0008` baseline, then apply the archived and active production chain. The checked-in baseline SQL, migration replay and inventory are now validated locally through `pnpm db:baseline:check`; an isolated D1 rebuild remains a separate operational drill and must not be confused with the live database.

## Required production safety

1. Back up and validate the target D1 before any production migration.
2. Apply only `apps/api/production-migrations/active/` through the protected deployment workflow.
3. Run `pnpm db:baseline:check`, the full test/build gate and the post-deploy health/Cron checks.
4. Keep real Telegram, customer-notification, financial-reconciliation and small-value USDT/TRC20 evidence in `docs/production-acceptance-2026-12-01.md` or a later dated acceptance record.
