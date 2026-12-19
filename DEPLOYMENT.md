# DEPLOYMENT

## 当前本地基线

1. 安装 Node.js 22+ 与 pnpm 11。
2. 在项目根目录运行 `pnpm install`。
3. 运行 `pnpm cf:config:check`、`pnpm db:check`、`pnpm db:baseline:check`、`pnpm typecheck`、`pnpm lint`、`pnpm test` 和 `pnpm build`。
4. 运行 `pnpm dev`，前端默认监听 3000，API 默认监听 8787。

## 当前生产 contract

生产 Wrangler 配置使用 `D1_SCHEMA_CONTRACT=production-0026`，并扫描 `apps/api/production-migrations/active/`。该 contract 选择 production adapter，覆盖认证、频道、CRM、套餐、订单、付款、媒体、Webhook 去重、订阅、SaaS 账本、USDT/TRC20 扫描和发布 Cron。未设置该值时仍运行开发 schema，避免本地数据库被错误解释。

生产 active migration 当前为 `0018`–`0026`。历史 `0009`–`0017` 保存在 `apps/api/production-migrations/archive/`，禁止将归档迁移重新放回 active 或将开发迁移应用到生产库。应用自有 `schema_migrations` 的 `0001`–`0008` 是外部生产 baseline ledger，与 Wrangler 的 `d1_migrations` 分开维护。

## 当前线上资源

- 前端：`https://telegram-ad-manager.pages.dev`
- API Worker：`https://tg-ad-manager-api.huaaplus.workers.dev`
- D1：`tg-ad-manager`
- R2：`tg-ad-manager-payment-proofs`
- Cron：`*/5 * * * *`
- GitHub Actions：`.github/workflows/deploy-frontend.yml` 自动部署 Pages；`.github/workflows/deploy-backend.yml` 在 `main` 后端相关路径变更时部署 Worker，也支持手动触发。
- Telegram Webhook：`.github/workflows/configure-telegram-webhook.yml` 负责注册和验证 `/webhooks/telegram`。

生产 Cron liveness 监控每 10 分钟运行一次，但 API 对心跳使用 25 分钟宽限期，以避免 GitHub Actions 调度延迟造成误报。`degraded` 表示 Cron 已产生心跳但某些附属任务异常，接口仍返回 HTTP 200 并在 JSON 中提供 `reason`；`down`、缺失快照或超过宽限期的快照才返回 HTTP 503。监控工作流会对瞬时网络错误重试并输出完整响应体。

## 最近正式部署

后端部署 workflow `46598753759` 对提交 `c884430` 成功完成：

- 迁移前导出并验证生产 D1 备份；
- 应用 active migrations，包括 `0026_saas_crypto_usdt_tron.sql`；
- 部署 Worker；
- 配置 Telegram、Session、平台管理员和 TRON 收款相关 secrets；
- 验证 Bot identity；
- 注册 Bot 私聊命令菜单。

生产 health、readiness、Cron liveness 和未授权访问边界已在部署后验证。CI run `46598753769` 成功。最新自动化和人工验收边界见 `docs/production-acceptance-2026-12-01.md`。

## 后续生产变更顺序

生产变更必须使用已提交的当前 commit，并保留迁移前备份。标准门禁为：

```bash
pnpm cf:config:check
pnpm db:check
pnpm db:baseline:check
pnpm typecheck && pnpm lint && pnpm test && pnpm build
npx wrangler d1 migrations list tg-ad-manager --remote --config wrangler.production.jsonc
npx wrangler d1 migrations apply tg-ad-manager --remote --config wrangler.production.jsonc
```

不要把本地测试、部署成功、健康检查或 TRONSCAN 查询成功写成真实资金已到账。真实收款、退款、客户通知和 Telegram 业务 E2E 必须单独记录操作者和外部系统证据。

## Secret 规则

`TELEGRAM_BOT_TOKEN`、`SESSION_SECRET`、`TELEGRAM_WEBHOOK_SECRET`、`TELEGRAM_BOT_IDENTITY_ID`、`PLATFORM_ADMIN_TELEGRAM_IDS`、`TRON_USDT_RECEIVING_ADDRESS` 和 `TRONSCAN_API_KEY` 只通过 GitHub/Cloudflare Secret 输入，不提交 `.env` 或 Git。系统不保存钱包私钥或助记词。
