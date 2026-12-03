import { readFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";


type InventoryObject = {
  name: string;
  table?: string;
  sql?: string;
};

type Inventory = {
  objects: Record<string, InventoryObject[]>;
};

const root = process.cwd();
const inventory = JSON.parse(
  readFileSync(join(root, "docs/production-schema-inventory.json"), "utf8"),
) as Inventory;
const db = new DatabaseSync(":memory:");

const execute = (file: string) => db.exec(readFileSync(file, "utf8"));

execute(
  join(
    root,
    "apps/api/production-migrations/baseline/0001_core_foundation.sql",
  ),
);

for (const directory of ["archive", "active"]) {
  const migrationDirectory = join(
    root,
    "apps/api/production-migrations",
    directory,
  );
  for (const file of readdirSync(migrationDirectory)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    execute(join(migrationDirectory, file));
  }
}

const systemObjects = new Set(["_cf_KV", "d1_migrations", "sqlite_sequence"]);
const actualRows = db
  .prepare(
    "SELECT type, name, tbl_name AS \"table\", sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
  )
  .all() as Array<{
  type: string;
  name: string;
  table: string;
  sql: string | null;
}>;

const actual = new Map<string, Set<string>>();
for (const row of actualRows) {
  if (systemObjects.has(row.name)) continue;
  const names = actual.get(row.type) ?? new Set<string>();
  names.add(row.name);
  actual.set(row.type, names);
}

const failures: string[] = [];
for (const type of new Set([
  ...Object.keys(inventory.objects),
  ...actual.keys(),
])) {
  const expected = new Set(
    (inventory.objects[type] ?? [])
      .map((object) => object.name)
      .filter((name) => !systemObjects.has(name)),
  );
  const got = actual.get(type) ?? new Set<string>();
  const missing = [...expected].filter((name) => !got.has(name)).sort();
  const extra = [...got].filter((name) => !expected.has(name)).sort();
  if (missing.length || extra.length) {
    failures.push(
      `${type}: missing=[${missing.join(", ")}] extra=[${extra.join(", ")}]`,
    );
  }
}

const requiredColumns: Record<string, string[]> = {
  workspace_subscriptions: [
    "current_period_start",
    "current_period_end",
    "cancel_at_period_end",
  ],
  saas_financial_ledger_entries: ["idempotency_key", "amount_minor", "currency"],
  workspace_member_invitations: ["invited_telegram_user_id", "expires_at"],
  platform_admin_sessions: ["token_hash", "expires_at", "revoked_at"],
  ad_order_refunds: [
    "disbursement_method",
    "currency",
    "actual_amount_minor",
    "payment_submission_id",
  ],
  creative_media: [
    "media_group_id",
    "telegram_message_id",
    "source_chat_id",
    "review_status",
    "cleanup_status",
    "cleanup_marked_at",
    "cleanup_delete_after",
    "cleanup_reason",
    "cleanup_error",
    "deleted_at",
    "storage_object_key",
  ],
};
for (const [table, columns] of Object.entries(requiredColumns)) {
  const actualColumns = new Set(
    (
      db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{
        name: string;
      }>
    ).map((column) => column.name),
  );
  const missing = columns.filter((column) => !actualColumns.has(column));
  if (missing.length) failures.push(`${table}: missing columns=[${missing.join(", ")}]`);
}

const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
if (foreignKeys.length) failures.push(`foreign_key_check returned ${foreignKeys.length} row(s)`);

const migrationVersions = (
  db.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as Array<{
    version: string;
  }>
).map((row) => row.version);
const expectedVersions = ["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008"];
if (JSON.stringify(migrationVersions) !== JSON.stringify(expectedVersions)) {
  failures.push(
    `schema_migrations: expected=${expectedVersions.join(",")} actual=${migrationVersions.join(",")}`,
  );
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log("production baseline validation passed");
console.log(`application objects: ${actualRows.filter((row) => !systemObjects.has(row.name)).length}`);
console.log(`indexes: ${(actual.get("index") ?? new Set()).size}`);
console.log("foreign_key_check: empty");
console.log(`schema_migrations: ${migrationVersions.join(", ")}`);
