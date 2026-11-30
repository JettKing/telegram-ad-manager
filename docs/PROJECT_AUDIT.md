# TG Ad Manager 项目审计

- 审计基准：附件《TG Ad Manager V2.0 完整商业化 SaaS 产品开发总任务书》；本状态于 2026-11-30 按增量实现更新
- 仓库：`JettKing/telegram-ad-manager`
- 审计快照：2026-11-30，commit `2c2e5d3`（分支 `feat/v2-workspace-context`，与 `origin/main` 一致）
- 结论：**PARTIAL**。现有项目尚未达到计划书要求的完整商业化 SaaS，也不能据本地检查宣称生产就绪。此前增量已加入平台级 API、路由集成测试及 `/platform-admin` 基础管理页、`/subscription` 页面、独立平台管理员认证和 SaaS checkout 审核队列；本轮新增五个 workspace-scoped Bot 数据命令。最新门禁、提交及发布证据见 `DEVELOPMENT_PROGRESS.md`。
- 审计边界：按用户授权通过 GitHub `deploy-backend.yml` 部署生产。backend run `46325612659` 在部署前导出并验证生产 D1 备份（60 张表、完整性检查通过），上传备份 artifact；active migrations 无待执行项；Worker 发布成功。CI run `46325606589` 同样成功。Worker `/health/ready` 只读返回 200、ready=true，未登录 checkout 队列被拒绝。尚未执行真实 Telegram Mini App 登录及完整订阅/广告业务 E2E；staging D1 兼容性仍未核验，pre-0009 schema baseline 仍未知。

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
| Mini App 业务界面 | PARTIAL | `apps/web/src/App.tsx`、`apps/web/src/SubscriptionPage.tsx`、`apps/web/src/styles.css` | 运营台/workspace 切换与 workspace 订阅页面（计划权益/用量、人工 checkout 申请、期末取消和历史）已接入并通过 Pages 发布；workspace 与平台管理员 API 已部署到 Worker。仍缺专用广告编辑器、完整编辑能力、日/周/月日历、经营报表和账户生命周期；无浏览器 E2E 证据。
| Bot 与 Webhook | PARTIAL | `apps/api/src/app.ts`、`apps/api/src/telegram-bot-commands.ts`、`apps/api/src/telegram-bot-menu.ts`、`tests/telegram-bot-commands.test.ts`、`tests/telegram-bot-menu.test.ts` | `/start`、`/app`、`/help` 处理及五个 workspace-scoped 查询命令已部署；私聊命令菜单由 run `46327201667` 通过 Telegram `setMyCommands` 注册。仍缺完整素材接收和业务通知闭环；未完成真实 Telegram 用户端到端验收。 |
| 频道管理 | PARTIAL | `apps/api/src/channels.ts`、`apps/api/src/production-channels.ts`、频道测试 | 绑定/权限查询/复查有实现和测试；发布前新鲜权限校验及置顶权限独立校验仍应复核/强化。 |
| Telegram 媒体 | PARTIAL | `apps/api/src/media.ts`、`apps/api/src/production-media.ts`、媒体测试 | 图片、视频、animation、document 等路径有代码；audio、voice、video note 等类型未支持；相册自动 settle/迟到恢复未形成完整自动流程；未发现 `sendMediaGroup` 完整发布路径。R2 无依赖、故障回退和真实媒体端到端未本次验证。 |
| CRM/套餐/订单 | PARTIAL | `apps/api/src/production-business.ts`、`apps/api/src/app.ts`、`apps/web/src/App.tsx` | 有实际管理能力，但套餐字段、广告编辑内容/快照、工作空间全生命周期与完整订单流程未达到 V2.0。 |
| 排期/发布/删除 | PARTIAL | `apps/api/src/production-publishing.ts`、`apps/api/src/worker.ts`、`wrangler.production.jsonc` | 生产发布任务有幂等/不确定状态/受控重试的基础；本地新增 Cloudflare Queue consumer、按 taskId/attempt 原子认领及 Cron D1 轮询回退，并通过 Worker/发布仓库测试；尚待推送部署和真实 Queue/API 验收，前端日历弱、重复排期有限。 |
| 财务与退款 | PARTIAL | `apps/api/src/production-payments.ts`、`apps/api/production-migrations/active/0018_refund_disbursement.sql`、`0019_multi_currency_finance.sql` | 有人工审核、多币种和退款/实际出款逻辑基础；全链路对账和生产真实资金业务验收仍待完成。广告收款与 SaaS 订阅财务必须保持区分。 |
| SaaS 订阅/权益 | PARTIAL / P1 | `apps/api/production-migrations/active/0020`–`0024`、`apps/api/src/production-subscription.ts`、`apps/api/src/app.ts`、`apps/web/src/SubscriptionPage.tsx`、`scripts/test-subscription-api.ts` | workspace plans/overview/checkout/review/cancel/history、权益/用量、退款/调整 ledger、邀请和平台管理员会话/API 已部署；生产 D1 migrations 0020–0024 于 run `46322223502` 成功应用。commit `7130295` 的 SaaS checkout 凭证上传、私有预览、审计和失败补偿于 backend run `46326678695` 部署成功，无新增 migration。仍无真实收款；真实 R2 文件上传/预览、staging compatibility 与 Telegram session E2E 未验收。 |
| 超级管理员后台 | PARTIAL / P1 | `apps/api/src/platform-admin-auth.ts`、`apps/api/src/app.ts`、`apps/api/production-migrations/active/0024_platform_admin_sessions.sql`、`apps/web/src/PlatformAdmin.tsx` | 独立 Telegram initData 登录、服务端白名单、独立 D1 session/hash-only token/过期撤销、独立前端 token、SaaS checkout 审核队列及私有凭证预览 API 已部署；生产 allowlist secret 已配置。未登录 checkout 队列和凭证预览均返回 `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`。未在 Telegram 内完成真实用户登录 E2E；`/platform-admin` 仍是同源 SPA；订阅人工延长/调整/暂停、系统错误/API 日志与监控未覆盖。 |
| 数据库及迁移 | PARTIAL / BLOCKED | `apps/api/migrations/`、`apps/api/production-migrations/`、`scripts/check-migrations.ts` | 开发迁移连续性检查通过；生产链 0009 前置 schema baseline 在仓库外且未验证，不能从 repo 重建生产库。开发表模型与计划清单部分不同；tenant/workspace 复合数据库约束不足。 |
| CI/CD/安全测试/运维 | PARTIAL | `.github/workflows/`、`wrangler.production.jsonc`、`tests/` | 有 CI/部署/备份/恢复演练/监控工作流定义；Queue consumer 已在本地实现但尚待部署/实投验证；隔离 staging、浏览器 E2E、依赖漏洞扫描/真安全门禁、Cloudflare D1 完整恢复演练和线上运行指标仍不足。 |
| 真实部署/Telegram 验收 | PARTIAL / BLOCKED | backend runs `46326678695`、`46327201667` | commit `7130295` 和 `a1181ad` 均由生产 backend workflow 成功部署。run `46326678695` 备份 artifact `15336660167`、active migrations 无待应用项、Worker version `8efa95d1-abae-45ea-8e1a-a26bf7fa555b`；run `46327201667` artifact `15336775299`、无待应用 migration、Worker version `37313c37-d4e5-4131-b429-604510c71e4a`，并成功注册 Telegram 私聊命令菜单。最新只读探针：Worker `/health/ready` HTTP 200/ready；未认证 checkout 队列与凭证预览均返回 401。未执行真实 Telegram Mini App 用户登录、凭证真实上传/下载、广告发布或真实收款 E2E；pre-0009 schema baseline 及 staging compatibility 仍未验证。

## 3. 主要优先级

### P0：隔离和迁移基线

1. 本分支已实现显式 workspace 切换和会话 workspace 绑定；路由级测试已覆盖工作空间列表、跨 tenant 合法切换、角色更新、越权拒绝及旧 session 撤销。隔离 staging schema 验证、并发切换验证及首次登录引导式选择体验仍待完成。
2. 增加跨租户、跨 workspace 的负向测试，覆盖读、写、删除、导出、财务凭证、任务重试、媒体及成员管理。
3. 获取授权的生产 D1 备份、migration ledger 和 schema 快照，在隔离副本核对生产 adapter 和迁移；审计阶段不对生产 D1 写入，不批量重放归档迁移。

### P1：收费闭环及关键功能

1. 生产 migrations `0020_workspace_subscriptions.sql` 至 `0024_platform_admin_sessions.sql` 已应用并部署；SQLite fixture 覆盖免费版初始化、workspace 隔离、checkout 幂等/冲突、审核/取消/历史、月额度、财务退款与调整、邀请/成员和 RBAC。所有生产 API 仍需通过真实 Telegram 用户流程和 staging 兼容验证；不得把部署成功夸大为完整收费闭环。
2. 平台管理员独立认证、基础管理页、订阅申请审核队列、SaaS 凭证上传及私有预览已部署，allowlist 已配置；继续补齐订阅人工生命周期、系统运维视图与独立部署边界，并完成 staging/真实 Telegram 验收。
3. 订阅计划、权益用量和人工付款申请页面已有本地实现；继续增加 workspace 生命周期管理、广告编辑器、完整套餐字段、日/周/月排期、经营报表与账户体验。
4. Bot 私聊菜单、`/start`、`/app`、`/help` 和五个 workspace-scoped 查询命令已部署；继续补齐通知闭环、媒体类型、相册自动恢复与合法相册发布；明确 Queue consumer 或正式选择并监控 polling 架构。
5. 建立隔离 staging D1/Worker 测试、真实 Telegram 外部验收及 browser E2E；记录代码版本、环境和实际结果。

### P2：完整交付治理

1. 补齐/明确替代 V2.0 数据模型生命周期（订单与套餐快照、支付凭证、归档、pin/delete 任务、通用幂等/锁、订阅事件与付款等）。
2. 增加数据库层 tenant/workspace 复合约束、迁移执行测试、依赖/secret 安全扫描和可靠发布审批门禁。
3. 对齐 README、部署手册、进度、测试和阶段验收文档；提供可复现备份恢复、环境配置及 ZIP 验收流程。

## 4. 不能据本次审计声称的事项

- 最新生产证据：Bot 命令 commit `2c2e5d30fac96fbf5bf78164b9c2b447e492a7cc` 的 CI `46325606589` 与 backend `46325612659` 均成功；backend workflow 备份校验 60 张表及完整性、上传 artifact `15335259998`，active migrations 无待应用项，部署 Worker version `75317f2e-68b3-41fd-afac-c89887312922` 并核验生产 Bot identity。线上 Pages HTTP 200、`/health/ready` HTTP 200/ready、未登录 checkout 队列返回 `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`。这不验证白名单中的任一账号能完成真实登录；真实 Mini App/收费流程仍未 E2E 验收，完整后台仍 PARTIAL。
- 不能声称真实 Telegram Bot 登录、媒体接收、频道发布、相册发布/置顶/删除、客户通知均通过完整端到端验收。
- 不能声称生产订阅/收费闭环、计划要求的完整独立超级管理员 SaaS 后台或多租户安全已完整。虽然订阅 API、迁移及管理员基础认证已部署，人工 checkout 不是收款处理，且真实 Telegram 登录与完整业务 E2E 尚未验收；管理范围未完整覆盖。
- 本地 150 项 Vitest 测试（24 个文件）、SQLite/Hono fixture、类型检查和构建通过，不等于完整生产业务验收；另有 Worker health/readiness 200 及管理员未认证 401 的只读线上证据，但尚无浏览器 E2E、真实 Telegram initData 登录或订阅/收款端到端证据。
- 后端部署 workflow 已导出并验证预迁移备份、上传备份 artifact；本次生产 active migration apply 报告无待执行 migrations，Worker 已发布。此前 migrations 0020–0024 已在 run `46322223502` 应用；pre-0009 schema baseline 仍未在隔离 staging 重建验证。不能将 workflow 成功等同于 staging 兼容或完整业务验收。

## 5. 审计后的执行顺序

1. 完成 workspace 会话绑定/切换的隔离 staging schema 验证、并发切换检查，再推进其他身份与租户安全项。
2. 订阅 API 和 workspace UI、平台管理员独立 Telegram session 与 checkout 审核队列已部署；checkout 凭证上传/私有预览已本地实现、通过门禁，待提交和部署。后台功能范围仍 PARTIAL；继续做订阅人工生命周期管理和系统运维视图，并核实隔离 D1 migration/schema compatibility 与 Telegram E2E。
3. Bot 已有五个 workspace-scoped 查询命令；继续完成 `/app`、`/help`、媒体类型/相册、广告编辑器、日历、经营报表及发布/通知闭环。
4. 最后做 staging、真实 Telegram/Cloudflare 验收与最终交付。

此文档记录的是审计快照。任何外部运行/部署状态须附新的日期、commit 和可核实证据后更新。

## 6. 2026-11-30 增量审计：订阅人工生命周期（已部署，项目整体仍 PARTIAL）

- 平台管理员 API 已增补订阅 current/all 列表，以及延长、改计划、暂停、恢复、取消的受限操作；所有修改强制填写操作原因，利用条件更新/`updated_at` 乐观并发检查，并将 subscription event 与 platform audit 和订阅修改置于同一 D1 batch。FREE 订阅拒绝取消，同计划变更及无效周期/状态拒绝；当前无新增 migration。
- 平台管理员 SPA 已加入订阅列表、原因输入、按当前状态可用的按钮和二次确认；立即取消明确提示不代表退款。凭证预览状态文案同步修正。专项 Hono/SQLite 测试覆盖未认证和 workspace-only 会话拒绝、合法/非法动作、延长边界、计划变化、暂停/恢复/期末取消撤销、FREE 取消保护、并发冲突，以及事件或审计写入失败时回滚。
- 本地门禁：25 个 Vitest 文件/152 项及 finance/member invitation/subscription 三套 SQLite/Hono 集成、typecheck、lint、build、migration continuity、Cloudflare configuration 与 diff 检查均通过。commit `06424bd7f7119bdb4fb12d184bfc58e822eb6896` 已推送功能分支；backend run `46328357054` success，生产 D1 预迁移备份验证 60 张表、integrity=ok，artifact `15336554539`，active migration apply 两次均为 `No migrations to apply`，Worker version `7ed68c7f-3240-400c-92b5-5d21af1107cf`；Pages run `46328360232` success，deployment URL `https://343b4212.telegram-ad-manager.pages.dev`，前端 bundle 包含订阅生命周期面板。
- 部署后的只读探针：初次访问出现 Cloudflare 1010，重试后 `/health/ready` HTTP 200、`ready=true`、`blocking=[]`，未认证订阅列表 HTTP 401 / `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`，Pages 首页与发布 bundle HTTP 200。未认证 lifecycle POST 探针仍遇 Cloudflare 1010，故不记为线上路由拒绝验收；只依据本地 Hono/SQLite 测试覆盖该写路由授权。真实 Telegram 登录、真实凭证传输/收款、pre-0009 schema baseline 和 staging compatibility 仍需单独验收。


## 7. 2026-11-30 统一发布盘点（功能代码全部已上线，项目整体仍 PARTIAL）

以实现代码 SHA `68782eba6b02cc516fb8808d594c6cb1c069417a` 为基准，`feat/v2-workspace-context` 相对 `main` 有 7 个提交，其中 4 个核心功能增量：SaaS checkout 凭证上传/预览、Bot 私聊菜单注册、平台管理员订阅生命周期、Cloudflare Queue consumer。全部已有生产部署证据；`apps/web` 自 Pages SHA `06424bd` 后没有功能代码改动，backend 已部署至 `68782eb`。为统一版本，backend run `46329993050` 和 Pages run `46329995842` 均从 SHA `68782eb` 成功发布。因此截至该功能 SHA，**已完成的前后端功能中未上线数量为 0**。功能分支仍未合并 `main`；统一部署使用功能分支的生产 workflow。

backend 统一发布前导出并验证 D1 备份：60 张表、`integrity=ok`、dump ledger 显示 `0018, 0019`；artifact `15337553543`。当前 active migrations 两次均为 `No migrations to apply`（本次无 migration）。Worker version `4cac75e2-d622-4582-bb26-84244f999002`。部署探针：readiness HTTP 200 / `ready=true` / `blocking=[]`；未认证管理员订阅列表 HTTP 401；Pages 正式域和本次 URL `https://72bc4ac4.telegram-ad-manager.pages.dev` 均 HTTP 200。

“零项未上线”只指当前已经实现的代码，不代表计划书已完成。尚未完成/验收的主要目标仍有 Telegram 媒体类型和相册自动恢复/合法媒体组发布、广告编辑器/完整编辑、日历和重复排期、经营报表、系统运维/错误日志视图、隔离 staging/pre-0009 schema baseline 验证，以及真实 Telegram 登录、Queue 广告发布、R2 凭证传输和真实付款流程。不得将部署成功或只读探针记作这些 E2E 通过。
