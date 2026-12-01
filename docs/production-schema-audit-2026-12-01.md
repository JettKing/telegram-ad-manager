# 生产 D1 schema 全领域核对 — 2026-12-01

## 结论

生产路径未发现缺失表或缺失字段。`apps/api/src` 与 `packages/telegram/src` 中所有直接引用生产表的静态 SQL，除未接入生产契约的本地开发仓储/类和 3 条动态拼接片段外，均可在真实生产 schema 上编译通过。本次核对只读，未对生产 D1 执行任何写入、删除或迁移。

## 核对对象

- 账户：`bf9869d76a7fcbd9f75aefc5f98f3fbb`
- 生产库：`tg-ad-manager`（`d9a4ad54-d504-40d6-abd5-a3e978a8ff5a`）
- 数据来源：只读查询 `sqlite_master`，导出全部 table/index DDL，在本地 SQLite 重建镜像库
- 镜像库规模：**60 张业务表、70 个索引**
- 生产迁移账本 `d1_migrations`：`0001`、`0018`–`0025`，共 9 条；`0025_payment_proof_rate_limits.sql` 于 `2026-11-30 18:02:54` 应用
- 应用自有账本 `schema_migrations`：`0001`–`0008`

## 方法

1. 用 TypeScript AST 提取 `apps/api/src/production-*.ts` 中所有以 `SELECT` / `INSERT` / `UPDATE` / `DELETE` / `WITH` 开头的 SQL 模板字符串，共 **280 条**。
2. 把模板插值 `${...}` 替换为绑定占位符后，逐条在本地生产 schema 镜像库上执行 `prepare` 编译；编译只校验表、列、语法，不执行语句。
3. 对 `apps/api/src` 与 `packages/telegram/src` 全量源码重复扫描，只统计引用了生产表的语句，共 **374 条**。
4. 对无法自动编译的动态片段逐条人工核对字段。

## 结果

### 生产适配器（280 条）

| 结果 | 数量 | 说明 |
|---|---:|---|
| 编译通过 | 276 | 表、列、语法均与生产 schema 一致 |
| 动态片段人工核对 | 4 | 均为条件/片段拼接，非缺字段 |

4 条动态片段及核对结论：

- `production-identity.ts`：`legacyWorkspaceGuard` 子查询引用 `user_sessions.tenant_id`、`workspace_members`、`workspaces`，三者在生产 schema 均存在。
- `production-subscription.ts`：`platformCheckoutRequests` 的 `statusFilter` 引用 `saas_checkout_requests.status`，存在。
- `production-subscription.ts`：`platformSubscriptions` 的 `filter` 引用 `workspace_subscriptions.status`，存在。
- `production-business.ts`：动态 SELECT 为字符串片段（`mediaSql.replace(" VALUES (", " SELECT ")`），非独立语句；其完整拼装版本由同文件静态语句覆盖并通过。

### 全源码扫描（374 条）

| 结果 | 数量 | 说明 |
|---|---:|---|
| 编译通过 | 334 | 生产路径全部通过 |
| 旧开发仓储失败 | 37 | 仅指向本地开发 schema，未接入生产契约 |
| 动态片段人工核对 | 3 | 同上，字段均存在 |

旧开发仓储失败分布：

| 文件 | 失败数 | 性质 |
|---|---:|---|
| `apps/api/src/business.ts` | 9 | 本地 `ad_*` 开发 schema |
| `apps/api/src/channels.ts` | 7 | 本地开发 schema |
| `apps/api/src/identity.ts` | 1 | 本地开发 schema |
| `apps/api/src/payments.ts` | 4 | 本地 `ad_order_payments` 等 |
| `apps/api/src/publishing.ts` | 9 | 本地 `ad_publish_tasks`、`planned_at` 等 |
| `packages/telegram/src/webhook.ts`（`D1WebhookUpdateStore`） | 7 | 本地 webhook schema；生产使用同文件 `ProductionD1WebhookUpdateStore` |

生产契约下，`app.ts` 的 `channelRepository` / `mediaRepository` / `businessRepository` / `paymentRepository` / `publishRepository` 均通过 `productionContract(env)` 选择 `Production*` 仓储；排期创建路由同样显式走 `ProductionPublishRepository`。旧仓储仅在非 `production-0026` 契约下启用，因此其失败不影响生产路径。

### 按领域覆盖

| 领域 | 生产表 | 结果 |
|---|---|---|
| 身份 / 成员 / 平台管理员 | `users`、`user_sessions`、`tenants`、`tenant_members`、`workspace_members`、`workspaces`、`workspace_member_invitations`、`platform_admin_sessions` | 通过 |
| 频道 | `telegram_channels`、`telegram_channel_permissions` | 通过 |
| CRM / 套餐 / 订单 | `ad_customers`、`ad_packages`、`ad_orders`、`ad_creatives`、`creative_media` | 通过 |
| 付款 / 退款 / 账本 | `payment_submissions`、`payment_proof_uploads`、`payment_proof_upload_rate_limits`、`ad_order_refunds`、`financial_ledger_entries` | 通过 |
| 排期 / 发布 | `ad_schedules`、`publish_tasks`、`publish_task_logs`、`publish_expiration_failures` | 通过 |
| 媒体 | `creative_media`、`media_groups`、`media_group_items` | 通过 |
| 客户通知 | `customer_notification_outbox` | 通过 |
| 审计 | `audit_logs`、`saas_platform_audit_events` | 通过 |
| 订阅 / SaaS 账本 | `workspace_subscriptions`、`saas_subscription_plans`、`saas_subscription_prices`、`saas_plan_entitlements`、`saas_checkout_requests`、`saas_subscription_events`、`saas_financial_ledger_entries`、`workspace_subscription_usage`、`workspace_subscription_usage_events` | 通过 |
| 运维监控 | `ops_alert_events`、`ops_health_snapshots`、`ops_notification_channels`、`ops_notification_outbox` | 通过 |
| Telegram Webhook | `telegram_updates`、`telegram_webhook_logs`、`telegram_init_data_replays` | 通过（生产类 `ProductionD1WebhookUpdateStore` / `D1ReplayStore`） |

## 差异清单

**无缺失表、无缺失字段、无多余生产写入。**

## 边界与后续

- `prepare` 编译通过只证明 SQL 的表/列/语法与生产 schema 一致，不证明 CHECK 约束值域、运行时数据、并发和 Telegram 外部行为。
- 本次未对生产 D1 做任何写入；隔离 D1 的写入回归、付款/退款对账、媒体 Webhook、客户通知送达和发布失败恢复仍需按 `TODO.md` 的 P0 验收项分别执行。
- 本文档在 0026 部署前生成；随后生产迁移 `0026_saas_crypto_usdt_tron.sql` 已由部署 workflow `46598753759` 应用。当前生产 contract 为 `production-0026`，0026 的表和索引已同步到 `docs/production-schema-inventory.json`，并由 `pnpm db:baseline:check` 验证。
