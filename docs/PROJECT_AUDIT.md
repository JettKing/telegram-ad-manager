# TG Ad Manager 项目审计

- 审计基准：附件《TG Ad Manager V2.0 完整商业化 SaaS 产品开发总任务书》；本状态于 2026-11-30 按增量实现更新
- 仓库：`JettKing/telegram-ad-manager`
- 审计快照：2026-11-30（仓库默认分支克隆，HEAD `e982926`，`main`，审计时工作树干净）
- 结论：**PARTIAL**。现有项目是可继续增量开发的 V1.1 代码基线，不是计划书要求的完整商业化 SaaS，也不能据本次本地检查宣称生产就绪。
- 审计边界：以上审计快照当时仅检查仓库源码、配置、测试与文档。后续用户明确授权推送和部署；提交 `2a59393` 已触发 CI、Pages 和 Worker 部署并通过，生产 API/Pages 只读健康检查为 HTTP 200。部署备份验证显示 D1 migrations 0018/0019 已记录、无待应用迁移。该部署未包含本文后续本地工作区中的 0020 订阅 migration；隔离 staging 和真实业务用户流程仍未验收。详见进度文档。

## 1. 状态定义

- **COMPLETE**：需求有实际代码，并有适用自动化测试或可核实运行证据支持。若是真实外部功能，还需明确真实环境证据。
- **PARTIAL**：有部分代码/界面/测试，但未达到计划要求或未完成端到端验证。
- **MISSING**：未找到足以支持功能存在的代码或配置。
- **BROKEN**：已有实现，但有明确错误或阻断证据。
- **BLOCKED**：需要外部账号、授权、生产 schema 基线或其他外部条件才能验证/继续。

## 2. 现状摘要

### 有代码和本地验证的基础

- React、TypeScript、Vite Mini App，Telegram WebApp SDK 初始化以及服务端 initData HMAC/新鲜度/replay 校验：`apps/web/src/telegram.ts`、`apps/api/src/app.ts`、`packages/telegram/src/index.ts`。
- API 会话、workspace RBAC 基础、频道绑定及复查、客户/套餐/订单、付款/退款/财务、排期/发布任务、媒体审核/预览、成员/审计等部分业务路径：`apps/api/src/`、`apps/web/src/App.tsx`。
- Telegram webhook secret-token 与 update 去重/重试基础；媒体入库与相册状态管理：`packages/telegram/src/webhook.ts`、`apps/api/src/production-media.ts`。
- 开发与生产迁移分开；备份验证、CI、部署工作流和 Cron 配置已存在：`apps/api/migrations/`、`apps/api/production-migrations/`、`.github/workflows/`。
- 审计当时本地运行：`pnpm typecheck`、`pnpm lint`、`pnpm db:check`、`pnpm test`、`pnpm build`、`pnpm cf:config:check` 全部 exit code 0。`pnpm test` 报告 22 个测试文件、129 项通过，并通过 SQLite finance integration fixture。`lint` 脚本当前本质是 TypeScript 检查，不是 ESLint。

### 与 V2.0 的关键差距

| 模块 | 状态 | 代码位置/证据 | 主要差距 |
| --- | --- | --- | --- |
| Telegram 登录 | PARTIAL | `packages/telegram/src/index.ts`、`apps/api/src/app.ts`、`tests/telegram-auth-webhook.test.ts` | 自动化测试通过；真实 Mini App/生产端到端未在本次重新验证。会话采用 JSON Bearer token，客户端可读存储，不符合计划优先的 HttpOnly Cookie + CSRF 方向。 |
| 多租户与 workspace | PARTIAL / P0 改进中 | `apps/api/src/production-identity.ts`、`apps/api/src/app.ts`、`apps/web/src/App.tsx` | 本分支已将新生产会话签名绑定到 tenant/workspace，新增成员资格校验的 workspace 列表/切换 API 与 Mini App 选择器；新增会话和客户端切换专项测试通过。首次登录仍以默认首选空间进入后可切换；需完成接口集成测试和 staging schema 验证后才能标记 COMPLETE。 |
| 角色与权限 | PARTIAL | `apps/api/src/identity.ts`、`apps/api/src/production-identity.ts`、`tests/identity-rbac.test.ts` | Owner/Admin/Manager/Editor/Finance/Viewer 基础权限有实现；独立超级管理员授权、全量细粒度权限及全面越权测试不足。 |
| Mini App 业务界面 | PARTIAL | `apps/web/src/App.tsx`、`apps/web/src/styles.css` | 已连接 API 的运营台及 workspace 切换选择器存在；仍缺专用广告编辑器、完整编辑能力、日/周/月日历、经营报表、订阅/账户页。无前端浏览器 E2E 证据。 |
| Bot 与 Webhook | PARTIAL | `apps/api/src/app.ts`、`packages/telegram/src/webhook.ts` | webhook 鉴权/去重路径存在；未见计划要求的完整 `/app`、`/help`、`/channels`、`/orders`、`/media`、`/plan`、`/account` 命令及完整通知闭环。现有文档记载部分真实验收，但本次未复核线上。 |
| 频道管理 | PARTIAL | `apps/api/src/channels.ts`、`apps/api/src/production-channels.ts`、频道测试 | 绑定/权限查询/复查有实现和测试；发布前新鲜权限校验及置顶权限独立校验仍应复核/强化。 |
| Telegram 媒体 | PARTIAL | `apps/api/src/media.ts`、`apps/api/src/production-media.ts`、媒体测试 | 图片、视频、animation、document 等路径有代码；audio、voice、video note 等类型未支持；相册自动 settle/迟到恢复未形成完整自动流程；未发现 `sendMediaGroup` 完整发布路径。R2 无依赖、故障回退和真实媒体端到端未本次验证。 |
| CRM/套餐/订单 | PARTIAL | `apps/api/src/production-business.ts`、`apps/api/src/app.ts`、`apps/web/src/App.tsx` | 有实际管理能力，但套餐字段、广告编辑内容/快照、工作空间全生命周期与完整订单流程未达到 V2.0。 |
| 排期/发布/删除 | PARTIAL | `apps/api/src/production-publishing.ts`、`apps/api/src/production-operations.ts` | 生产发布任务有幂等/不确定状态/受控重试的代码基础；前端日历弱，重复排期有限，Queue 配置有 producer 但无 consumer，需隔离 D1/真实 API 验收。 |
| 财务与退款 | PARTIAL | `apps/api/src/production-payments.ts`、`apps/api/production-migrations/active/0018_refund_disbursement.sql`、`0019_multi_currency_finance.sql` | 有人工审核、多币种和退款/实际出款逻辑基础；全链路对账和生产真实资金业务验收仍待完成。广告收款与 SaaS 订阅财务必须保持区分。 |
| SaaS 订阅/权益 | PARTIAL / P1 | `apps/api/production-migrations/active/0020_workspace_subscriptions.sql`、`0021_saas_financial_ledger.sql`、`0022_workspace_member_invitations.sql`、`apps/api/src/production-subscription.ts`、`apps/api/src/production-admin.ts`、`apps/api/src/app.ts` | 本地已实现 workspace 级套餐、订阅兜底、checkout、取消/历史、白名单审核、到期处理和 usage repository/API；订单建单+monthly_orders 消费、频道绑定+max_channels 校验，以及成员邀请/接受+审计均以 batch 约束；`max_members` 覆盖活跃成员恢复和 pending 邀请名额预留。审核状态、订阅替换、checkout event、订阅收入 ledger charge、取消审计、到期事件和 FREE 回落均有 SQLite 原子成功/失败回滚覆盖；独立 Hono 路由脚本验证邀请身份、接受和 RBAC。0020-0022 尚未部署，线上生产路由不可用；完整订阅 Hono 路由集成、staging schema、退款/调整 ledger 与统计 API 未闭环。 |
| 超级管理员后台 | MISSING / P1 | 未发现独立全租户管理员应用/服务端授权闭环 | 当前工作空间管理 UI 不等同 SaaS 平台管理员后台；需要独立服务端身份与审计。 |
| 数据库及迁移 | PARTIAL / BLOCKED | `apps/api/migrations/`、`apps/api/production-migrations/`、`scripts/check-migrations.ts` | 开发迁移连续性检查通过；生产链 0009 前置 schema baseline 在仓库外且未验证，不能从 repo 重建生产库。开发表模型与计划清单部分不同；tenant/workspace 复合数据库约束不足。 |
| CI/CD/安全测试/运维 | PARTIAL | `.github/workflows/`、`wrangler.production.jsonc`、`tests/` | 有 CI/部署/备份/恢复演练/监控工作流定义；Queue consumer、隔离 staging、浏览器 E2E、依赖漏洞扫描/真安全门禁、Cloudflare D1 完整恢复演练和当前线上状态独立核验不足。 |
| 真实部署/Telegram 验收 | PARTIAL / BLOCKED | GitHub Actions runs `46314185626`、`46314278773`；只读生产 health checks | 本轮授权发布的 CI、Pages、Worker workflow 均成功，Pages 与 API health 返回 HTTP 200；未执行真实 Telegram 登录/频道业务流程或生产功能端到端验收。 |

## 3. 主要优先级

### P0：隔离和迁移基线

1. 本分支已实现显式 workspace 切换和会话 workspace 绑定；路由级测试已覆盖工作空间列表、跨 tenant 合法切换、角色更新、越权拒绝及旧 session 撤销。隔离 staging schema 验证、并发切换验证及首次登录引导式选择体验仍待完成。
2. 增加跨租户、跨 workspace 的负向测试，覆盖读、写、删除、导出、财务凭证、任务重试、媒体及成员管理。
3. 获取授权的生产 D1 备份、migration ledger 和 schema 快照，在隔离副本核对生产 adapter 和迁移；审计阶段不对生产 D1 写入，不批量重放归档迁移。

### P1：收费闭环及关键功能

1. 本地生产 migrations `0020_workspace_subscriptions.sql` 至 `0022_workspace_member_invitations.sql` 和订阅 repository/API 已实现；SQLite fixture 覆盖免费版初始化、workspace 隔离、checkout 幂等/冲突、审核激活/重复审核、取消到期恢复 FREE、月额度幂等/超额拒绝、订单/额度失败回滚、频道数上限、订阅 charge 独立入账、邀请额度预留/接受/审计回滚及 Hono 身份/RBAC 路由。0020-0022 未部署且无 staging schema 验证，完整收费能力仍 BLOCKED。
2. 提供独立超级管理员授权与后台，服务端验证身份，敏感变更审计。
3. 增加 workspace 创建/管理、广告编辑器、完整套餐字段、日/周/月排期、经营报表、订阅/账户体验。
4. 补齐 Bot 命令/通知、媒体类型、相册自动恢复与合法相册发布；明确 Queue consumer 或正式选择并监控 polling 架构。
5. 建立隔离 staging D1/Worker 测试、真实 Telegram 外部验收及 browser E2E；记录代码版本、环境和实际结果。

### P2：完整交付治理

1. 补齐/明确替代 V2.0 数据模型生命周期（订单与套餐快照、支付凭证、归档、pin/delete 任务、通用幂等/锁、订阅事件与付款等）。
2. 增加数据库层 tenant/workspace 复合约束、迁移执行测试、依赖/secret 安全扫描和可靠发布审批门禁。
3. 对齐 README、部署手册、进度、测试和阶段验收文档；提供可复现备份恢复、环境配置及 ZIP 验收流程。

## 4. 不能据本次审计声称的事项

- 只确认了已部署提交 `2a59393` 的 Pages/Worker workflow 成功及 Pages/API health HTTP 200；订阅代码后的 CI 有成功记录但相关订阅改动未由该次 Worker 部署发布。不能外推为生产 D1 业务查询、Secrets、Cron、Queue、R2 的完整端到端可用，也不能把未推送的 migration `0020` 视为已部署。
- 不能声称真实 Telegram Bot 登录、媒体接收、频道发布、相册发布/置顶/删除、客户通知均通过完整端到端验收。
- 不能声称生产订阅/收费已上线、独立超级管理员 SaaS 后台已存在或多租户安全已完整。checkout 审核目前只有独立的服务端 Telegram ID 白名单 gate 测试与路由保护，尚无独立管理界面，且 0020 未部署。
- 本地 138 项 Vitest 测试、SQLite fixture、类型检查和构建通过，不等于生产部署、真实 Telegram API 测试或完整业务验收；提交 `140e9bf` 的 SaaS ledger CI 已通过，但尚无 staging/production schema 验证或部署证据。
- 后端部署 workflow 的生产 D1 备份校验通过且迁移账本记录 0018、0019，部署期间无待应用 migration；仍未独立重建/验证 pre-0009 schema baseline。不得把本地 SQLite fixture 当作 staging/production 验收。

## 5. 审计后的执行顺序

1. 完成 workspace 会话绑定/切换的隔离 staging schema 验证、并发切换检查，再推进其他身份与租户安全项。
2. 为订阅 plans/overview/checkout/review/cancel 补完整 production API SQLite 路由 fixture，并实现 SaaS ledger 退款/调整/统计 API；再以隔离 D1 复现/验证 schema，独立超级管理员后台完成后才评估迁移部署。
3. 扩展产品界面及 Bot/媒体/发布闭环。
4. 最后做 staging、真实 Telegram/Cloudflare 验收与最终交付。

此文档记录的是审计快照。任何外部运行/部署状态须附新的日期、commit 和可核实证据后更新。
