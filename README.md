# TG Ad Manager V1.1

TG Ad Manager 是 Telegram 广告管理 SaaS，提供 Telegram Bot、Mini App、Web 管理后台、Cloudflare Workers API 和 Cloudflare D1 持久化。

## 当前生产状态

当前生产 contract 为 `production-0026`，对应提交 `c884430` 的后端部署已成功完成。生产 D1 已应用 active migrations `0018`–`0026`；其中 `0026_saas_crypto_usdt_tron.sql` 已启用 USDT/TRC20 订阅收款数据结构和 Cron 扫描路径。

生产地址：

- 前端：`https://telegram-ad-manager.pages.dev`
- API Worker：`https://tg-ad-manager-api.huaaplus.workers.dev`

已确认的生产基础链路包括 Bot `/start`、Mini App 打开、测试频道绑定、测试频道发布和到期删除。线上 `/health/ready` 和 Cron liveness 正常。USDT/TRC20 自动收款已部署：系统只会在官方 TRON USDT 合约、TRC20 网络、收款地址、唯一金额和至少 20 个确认全部匹配时自动激活订阅。

必须区分代码/CI 通过、部署完成和真实生产业务验收。当前仍需用真实测试账号完成媒体入库/审核、完整订单至付款审核流程、多币种人工财务对账、客户通知送达、失败恢复，以及真实小额 USDT/TRC20 付款的端到端验收。系统不保存私钥/助记词、不自动转账、不实现自动续费。

最新验收证据见 [`docs/production-acceptance-2026-12-01.md`](docs/production-acceptance-2026-12-01.md)。

## 开发

```bash
pnpm install
pnpm cf:config:check
pnpm db:check
pnpm db:baseline:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm dev
```

前端默认监听 3000，API 默认监听 8787。健康接口为 `/health`、`/health/ready`、`/api/v1/health`，页面路由清单为 `/manus-routes.json`。

平台会话需要在受保护环境配置 `SESSION_SECRET`；Telegram 认证还需要 `TELEGRAM_BOT_TOKEN`，生产持久化需要 Cloudflare D1 binding。客户端使用 `Authorization: Bearer <session.token>`，不要把 Bot Token 或 Session Secret 放在前端。

## 文档

- [`plan.md`](plan.md)：实施、架构和 UI 设计计划。
- [`TODO.md`](TODO.md)：按阶段拆分的验收任务。
- [`PROJECT_STATUS.md`](PROJECT_STATUS.md)：当前真实状态和上线边界。
- [`docs/production-acceptance-2026-12-01.md`](docs/production-acceptance-2026-12-01.md)：最新生产验收记录。
- [`PRODUCTION_INTEGRATION.md`](PRODUCTION_INTEGRATION.md)：生产资源和集成边界；历史段落以时间戳为准。
- [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md)：表边界、约束和迁移说明。
- [`API_SPEC.md`](API_SPEC.md)：已实现 API 和 production contract。
- [`DEPLOYMENT.md`](DEPLOYMENT.md)：本地基线、生产配置和部署顺序。
- [`TEST_REPORT.md`](TEST_REPORT.md)：测试命令和外部联调边界。
- [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md)：仍存在的限制。
