# Production migration baseline

## Authority

The production D1 schema is governed by the live schema captured in [`docs/production-schema-inventory.json`](../../docs/production-schema-inventory.json). The inventory contains schema metadata only and no application data.

The production database currently has two historical ledgers:

- `schema_migrations`: application baseline versions `0001` through `0008`. These were applied before this repository owned the production migration chain.
- `d1_migrations`: Cloudflare/Wrangler records `0001_core_foundation.sql` and repository migrations `0018` through `0025`.

The `0001`–`0008` application ledger is the external baseline. The repository must not recreate it by copying `apps/api/migrations`, because production uses different table names and production-specific schema evolution.

## Repository chain

- `archive/0009`–`archive/0017`: reviewed production follow-up migrations.
- `active/0018`–`active/0025`: deployable production migrations.
- `D1_SCHEMA_CONTRACT=production-0025`: selects the production adapters and the active production lifecycle.

The active migration directory intentionally begins at `0018` because Cloudflare has already recorded those migrations on the live database. A zero-to-production rebuild must first provision the external `0001`–`0008` baseline, then apply the archived and active production chain. Until the SQL for that external baseline is reconstructed and validated on an isolated D1, production is not advertised as independently rebuildable.

## Required next validation

1. Reconstruct the pre-`0009` production baseline from the live schema and historical deployment artifacts.
2. Apply it to a disposable Cloudflare D1, then apply `0009`–`0025` in order.
3. Compare `sqlite_master` objects and required columns with this inventory.
4. Run the production API smoke suite against that disposable D1 before changing the production migration directory.
