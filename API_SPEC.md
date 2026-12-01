# API_SPEC

## 统一约定

所有业务接口使用 `/api/v1` 前缀。成功响应形如 `{ "ok": true, "data": ... }`；失败响应形如 `{ "ok": false, "error": { "code", "message", "details?", "requestId?" } }`。所有受保护接口从 Bearer Session 解析 Tenant/Workspace，不接受客户端传入的 `tenant_id` 来扩大查询范围。

## Production schema contract

当 `D1_SCHEMA_CONTRACT=production-0026` 时，路由使用 production adapter。生产迁移 active chain 为 `0018`–`0026`，外部 baseline ledger 为应用 `schema_migrations` 的 `0001`–`0008`。

| 领域 | 生产表 | 状态 |
|---|---|---|
| Telegram 登录/会话 | `users`、`tenant_members`、`workspace_members`、`user_sessions` | 已接入 |
| 频道 | `telegram_channels`、`telegram_channel_permissions` | 已接入 |
| CRM/套餐/订单 | `ad_customers`、`ad_packages`、`ad_orders`、`ad_creatives`、`creative_media` | 已接入 |
| 付款/流水 | `payment_submissions`、`financial_ledger_entries` | 已接入 |
| Webhook 去重 | `telegram_updates`、`telegram_webhook_logs` | 已接入 |
| 排期发布 Cron | `ad_schedules`、`publish_tasks`、`publish_task_logs` | 已接入 |
| SaaS 订阅/账本 | `workspace_subscriptions`、`saas_checkout_requests`、`saas_financial_ledger_entries` | 已接入 |
| USDT/TRC20 扫描 | `saas_crypto_payment_events`、`saas_crypto_scan_state` | 已接入 |

生产缺口会返回稳定错误码而不是回退到旧表，例如 `MEDIA_SOURCE_SCHEMA_REQUIRED`、`MEDIA_GROUP_SCHEMA_REQUIRED` 或 `REFUND_SCHEMA_UNAVAILABLE`。

## 既有接口

CRM：`GET/POST/PATCH /api/v1/customers`。套餐：`GET/POST/PATCH /api/v1/packages`。订单：`GET/POST /api/v1/orders`、`GET /api/v1/orders/:orderId`、`PATCH /api/v1/orders/:orderId/content`、`POST /api/v1/orders/:orderId/submit`、`POST /api/v1/orders/:orderId/transition`。付款：`GET/POST /api/v1/orders/:orderId/payments`、`POST /api/v1/finance/payments/:paymentId/review`。频道、媒体、排期、Telegram auth 和 Webhook 按 production adapter 提供，并受 RBAC 与工作空间隔离保护。

## SaaS 订阅和 USDT/TRC20

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/v1/subscription/plans` | `workspace:read` | 返回当前启用的订阅计划 |
| GET | `/api/v1/subscription` | `workspace:read` | 返回租户当前订阅、权益上限和当前周期用量 |
| POST | `/api/v1/subscription/checkout` | `settings:write` | 创建付费升级请求，要求 `planCode`、`billingPeriod` 和幂等 `idempotencyKey`；生产已配置时返回 USDT/TRC20 收款信息 |
| GET | `/api/v1/subscription/checkouts` | `settings:read` | 返回当前工作空间 checkout、唯一应付金额、支付状态、交易哈希和确认数 |
| POST | `/api/v1/admin/subscriptions/:requestId/review` | 平台管理员 | 审核订阅申请；人工审核和 TRONSCAN 达到确认门槛后的自动激活共用订阅切换与财务流水逻辑 |

免费计划会在本地租户首次初始化时自动创建。付费 checkout 初始为 `pending`；只有人工审核或 USDT/TRC20 扫描满足官方合约、地址、精确金额和 20 个确认等条件后才会激活。系统不保存钱包私钥/助记词，不自动转账，不实现自动续费。

退款审批与实际出款分开。任何未完成的真实财务对账或客户通知送达都必须按照 `docs/production-acceptance-2026-12-01.md` 单独验收，不得由健康检查替代。
