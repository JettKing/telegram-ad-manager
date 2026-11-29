# TG Ad Manager V2.0 开发进度

更新时间：2026-11-30（Asia/Shanghai）

## 当前阶段

**阶段三：SaaS 订阅/权益 — workspace 级 migration、订阅收入 ledger、生命周期原子处理、成员邀请/max_members、SaaS 财务退款/调整/统计 API、完整订阅 Hono 路由 SQLite fixture 与 `/subscription` workspace 前端闭环已实现；平台管理员基础 API/UI 与不依赖工作区 membership 的独立管理员认证已在本地实现并测试。全量本地门禁与本轮 GitHub CI/Pages 成功。管理员完整后台范围、Worker 发布和隔离 staging schema/migration 验证仍未完成；0020-0024 均未应用。**

审计报告：[`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md)

## 基线信息

- 仓库：`JettKing/telegram-ad-manager`
- 审计克隆 HEAD：`e982926`（浅克隆 `main`）
- 本地工作分支：`feat/v2-workspace-context`
- workspace 会话阶段已提交为 `2a59393` 并推送 `main`；本地工作分支继续保留。当前订阅阶段代码尚未部署，0020 migration 不在已部署版本中。
- 已查看 GitHub Actions 部署结果、生产 D1 备份校验摘要及生产 API/Pages 只读健康响应；未读取备份业务数据，未执行 Telegram 真实用户流程。

## 已完成

- 读取附件 V2.0 任务书全篇并对照仓库。
- 检查仓库结构、当前分支、HEAD、测试、迁移、前后端和部署文档。
- 建立 `docs/PROJECT_AUDIT.md`，记录按模块的 COMPLETE/PARTIAL/MISSING/BROKEN/BLOCKED 判断、证据路径、风险、优先级和外部验证边界。
- workspace 变更后本地门禁实跑通过：`pnpm typecheck`、`pnpm lint`、`pnpm db:check`、`pnpm test`（23 个测试文件、138 项）、`pnpm build`、`pnpm cf:config:check` 和 `git diff --check`。SQLite finance/subscription integration fixture 通过；新增 `tests/workspace-api.test.ts` 的 6 项 Hono 路由/D1 fixture 集成测试通过。实际 lint 命令当前为 TypeScript no-emit 检查。
- 为 SaaS 会员单独建立 `saas_*` / `workspace_subscription_*` schema，支持 FREE/PRO/BUSINESS 月年价格、计划权益、workspace 订阅唯一约束、checkout 幂等范围、审计事件和 usage 计量表；迁移不依赖不确定的 pre-0009 表结构。
- 新增 `ProductionSubscriptionRepository`：workspace-scoped plans/overview、免费版兜底、checkout 幂等/冲突、取消订阅、历史查询、白名单审核、到期扫描及 usage 额度记录。`app.ts` 本地连接 production contract 路由，并以 `PLATFORM_ADMIN_TELEGRAM_IDS` 独立校验平台审核员 Telegram ID（不依赖 workspace 管理角色）；取消/审核动作写入平台审计事件。
- SQLite 生命周期 fixture 实际应用 0020/0021 并验证 FREE 初始化与 workspace 隔离、checkout 幂等和冲突、审核激活 PRO、重复审核幂等、取消到期后恢复 FREE、月订单用量事件幂等及超限拒绝；也实测生产订单与额度同批提交（超限不落单、写订单失败时额度/creative 回滚）及频道数上限原子 upsert。新增独立 `saas_financial_ledger_entries`，审核通过的订阅 charge 与订阅激活、事件及审计在同一 D1 batch；SQLite 断言金额/币种/来源关联及唯一性。
- `workspace-api.test.ts` 扩展到 6 项：验证独立 platform Telegram-ID 白名单 gate 不依赖 workspace 管理角色，workspace owner 不在白名单会被拒绝；审计路由闭环仍有 SQLite fixture 覆盖缺口。专项 SQLite/typecheck/migration 检查通过；全量回归/build 在本增量之后仍需重跑。
- 新增 production migration `0022_workspace_member_invitations.sql` 及邀请列表/创建/接受 API：邀请以 Telegram user ID 绑定，7 天有效；pending 邀请预留 `max_members` 名额，创建/审计同批写入；接受时核验 session 的 Telegram 身份，更新 tenant/workspace membership、接受状态及审计同批写入；恢复 suspended 成员也校验额度。到期邀请在重邀路径清理，已占满额度或过期订阅降级后不允许接受超额邀请。
- `scripts/test-member-invitation-api.ts` 使用 `node:sqlite` + `node:assert` 运行真实 Hono 路由并纳入 `pnpm test`；验证额度预留/超额拒绝、错误邀请身份拒绝、正确身份接受、成员角色关系、审计及 viewer 权限拒绝。finance SQLite fixture 另验证接受审计失败会回滚整批更新和额度上限。
- SaaS ledger 退款/调整增量全量门禁通过：23 个 Vitest 文件/138 项；production finance/member SQLite/Hono integrations；typecheck、lint、migration check（active 0018-0023）、Cloudflare config check、build 及 `git diff --check`。这些是本地 SQLite/schema fixture 结果，不构成 Cloudflare staging/生产 schema 验证。
- 新增 migration `0023_saas_ledger_adjustments.sql` 为 SaaS ledger 增加唯一幂等键；仅平台管理员 API 可登记退款/debit 或调整 credit/debit，分录与平台审计同批写入，退款总额不得超过该订阅已入账收费减已退款余额。支持按币种的收费、退款、调整和净收入汇总及每日趋势，最多查询 366 天。SQLite 验证超额退款拒绝、幂等重放、收入计算和无效范围；Hono route 验证白名单用户可登记退款、重放不重复入账并读取 summary，非白名单用户被拒绝。
- 新增 `scripts/test-subscription-api.ts`，真实运行 Hono production-contract 路由与 SQLite：plans、workspace-scoped overview、checkout 幂等及输入校验、平台白名单审核通过/拒绝、重复审核冲突、付费订阅取消、历史范围及未授权平台管理员拒绝；已并入 `pnpm test`。本轮 `pnpm test` 通过（23 个 Vitest 文件/138 项，加 finance/member/subscription 三个 SQLite/Hono integration scripts）；typecheck、lint、db:check（active 0018–0023）、Cloudflare config check、build 和 `git diff --check` 全通过。
- 新增平台管理员全局 API：总览、全租户用户/工作空间搜索、平台审计读取、用户停用/恢复。停用与会话撤销、平台审计同批写入，禁止停用操作者自身；服务端独立检查 `PLATFORM_ADMIN_TELEGRAM_IDS`。`scripts/test-subscription-api.ts` 使用签名 Telegram initData 验证管理员登录；测试管理员账号无 workspace membership 仍可登录、管理员与 workspace bearer token 隔离、普通用户不能获取 admin session、initData replay 拒绝、会话哈希存储/过期/撤销、allowlist 及 schema fail-closed、非法状态拒绝、用户状态审计和会话撤销。上述为本地 SQLite/Hono fixture。
- `/platform-admin` 是现有 Mini App SPA 内的独立路径，不是独立部署应用；页面展示平台概览、用户及工作空间检索、平台审计和带二次确认的用户停用/恢复，并明确标注基础版、功能范围有限及线上 API 未发布。本轮已将它从 `authenticate()`/workspace session 切换为独立管理员登录、token、me/logout API，不要求 workspace membership。订阅/付款审核的管理体验、系统错误/API 日志和完整 SaaS 运维管理仍未完成。
- 管理员审查整改后重新执行全量门禁：`pnpm test`（23 文件/138 项及 finance/member/subscription 三套 SQLite/Hono integration）、`pnpm typecheck`、`pnpm lint`、`pnpm db:check`（active production migrations 0018–0024）、`pnpm cf:config:check`、`pnpm build`、`git diff --check` 与 route manifest JSON 校验均通过。所有结果仅为本地源码/SQLite fixture 验证，不构成真实 D1 行为或线上端到端证据。
- 本轮新增 `apps/web/src/SubscriptionPage.tsx`：从 SPA 导航及深链 `/subscription` 进入，展示当前 workspace 的 plan/status/周期、权益用量和可用计划/价格；提供受 `settings:write` 权限保护的人工 checkout 申请及带确认的期末取消，并展示订阅事件历史。新增 workspace-scoped checkout request API；页面跟踪待审核申请并避免重复提交。API client 覆盖 plans/overview/checkout requests/checkout/cancel/history；页面明确 checkout 不直接扣款。`manus-routes.json` 已同步实际导航页面。
- 订阅取消与 checkout rejection 会写入 `saas_platform_audit_events` 而非 `saas_subscription_events`；为避免 UI 历史遗漏，`ProductionSubscriptionRepository.history()` 现合并 workspace 范围内的取消/拒绝审计记录。SQLite/Hono fixture 覆盖 checkout request 状态和 workspace 隔离、审核/拒绝历史与 cancel event。
- 本轮最终本地门禁通过：`pnpm typecheck`、`pnpm lint`、`pnpm test`（23 个 Vitest 文件/138 项及 finance/member/subscription 三套 SQLite/Hono scripts）、`pnpm build`（生产 CSS 35.66 KB）、`pnpm db:check`（active 0018–0024）、`pnpm cf:config:check`、route manifest JSON 校验及 `git diff --check`。这些不构成浏览器 E2E、Cloudflare D1 schema 验收或 Worker/API 发布证据。

本轮只读审查发现重复提交和拒绝审核历史遗漏；已新增 workspace-scoped `/api/v1/subscription/checkouts` 列表，前端存在 pending 申请或无法读取申请状态时禁用新申请，并在历史接口中合并 `subscription.checkout_rejected` 审计事件。SQLite/Hono 断言与最终全量验证已通过。

### 2026-11-30 增量：平台管理员独立认证（本地）

- 新增管理员 Telegram initData 专用入口，严格 5 分钟新鲜度并复用 Telegram 签名验证与 replay store；成功后仅当 Telegram ID 在服务端白名单时签发独立随机 bearer token，不调用普通用户 provisioning 或创建 workspace。
- 新增独立 D1 session repository 与 production migration `0024_platform_admin_sessions.sql`：session token 用 SHA-256 哈希落库；默认 30 分钟、上限 60 分钟，服务端逐请求校验 session 状态/到期/当前管理员白名单；登出即时撤销。权限 API、订阅付款审核、平台审计、用户停用/恢复、SaaS 财务端点均改为只接受独立管理员 session，workspace session 不再继承管理员权限。
- `/platform-admin` 改为使用独立 localStorage key 与管理员登录/me/logout API，不读取 workspace session。管理 UI 仍是同一 SPA 页面，且后台功能范围并未完成。
- `scripts/test-subscription-api.ts` 本地 Hono/SQLite 验证：无 workspace member 记录的已授权管理员可登录；普通 workspace token 被管理员端点拒绝；非白名单管理员登录拒绝；initData replay 被拒绝；session 只存哈希、到期和 logout revoke、生效 allowlist 变更及缺少普通 workspace `SESSION_SECRET` 的独立登录行为均被验证；平台用户停用审计与防止管理员停用自身仍通过。 补充覆盖篡改 initData 的签名拒绝和超过 5 分钟的过期拒绝。
- 迁移 0024 仅进入本地代码；生产 pre-0009 基线、staging migration ledger 和数据库隔离边界仍未证实，因此未执行 Cloudflare migration，也未发布后端 Worker/API。

## 部分完成 / 发现的阻断

- 新生产会话已将 tenant/workspace 纳入签名 payload；服务端授权查询按该 workspace 的活跃成员关系约束。新增 `/api/v1/workspaces`、`POST /api/v1/workspaces/select` 与 Mini App 下拉选择器，切换时签发新会话并撤销旧会话。首次登录仍以默认空间进入后可切换。
- 当前已部署 Worker 尚未包含这些改动，生产订阅路由和本轮管理员独立认证仍不可用。0020-0024 均未部署；在缺少匹配 staging D1/schema 验证时不会触发生产 migration。plans/overview/checkout/checkouts/review/cancel/history 与平台管理员 API 已有本地 Hono+SQLite 路由 fixture；前端 Pages 发布不等于后端上线，也不是线上端到端验证。
- Cloudflare 只读核验：`tg-ad-manager-stage2-test` Worker (`GET /accounts/{account_id}/workers/scripts/{script_name}/settings`) 的 `DB` 绑定为 D1 `tg-ad-manager-stage1-test-20261119`（UUID `9c22f6da-a1dd-48cb-b455-46ccbdb84098`）；该 D1 有 43 张表、`schema_migrations` 仅有 `version/applied_at` 列且当前无迁移记录，未见 `saas_*` 或 `workspace_subscriptions` 表。另一 D1 `tg-ad-manager-isolated-migration-20261121`（UUID `6a2a9050-f959-4a93-becd-9e41e89120a7`）只有 `_cf_KV`、Telegram identity/replay/webhook 基础表，不是 stage2 Worker 的绑定数据库。以上通过 Cloudflare D1 `POST /accounts/{account_id}/d1/database/{database_id}/query` 的只读 `sqlite_schema`/`PRAGMA table_info`/ledger SELECT 获得；只读探测失败时未写入数据。本轮未执行 migration、Worker deployment 或业务数据查询。
- `monthly_orders` 已在 production API 建单事务内完成余额检查/用量记录/订单写入；`max_channels` 已在生产频道 upsert 的 D1 batch 中执行限额；`max_members` 已覆盖活跃成员恢复和 pending 邀请预留/接受。SQLite 验证上限和失败回滚。订单规则：成功建单计一次，退款/取消不返还，建单失败不计用量。
- Checkout 审核的申请状态、订阅替换、唯一 checkout event、SaaS 收入 ledger 与审计已放在 D1 batch；退款/调整分录+平台审计也按批处理并以唯一幂等键防重，退款有余额检查；管理 summary 返回按币种净收入及每日趋势。取消状态+审计、到期状态+生命周期事件+FREE 回落也按 workspace 分批原子处理；SQLite trigger 注入失败时验证整批回滚。`/subscription` workspace UI 与相关 Hono 路由 fixture 已本地实现；独立管理员认证已本地实现并有 Hono/SQLite fixture；staging/API 部署仍未实现/验收。
- 平台管理员认证现已独立于工作区会话，允许白名单内且没有 SaaS 用户/工作区成员记录的 Telegram 账号登录；会话记录仅存哈希，支持过期/登出撤销和请求时白名单重验。平台后台仍为基础版本，计划要求的用户详情/订阅与付款审核全流程、系统监控/API 错误日志等范围未完成，独立部署边界和跨租户数据仍只能在本地 fixture 验证。
- 生产 D1 的早期 schema baseline 不在仓库；Cloudflare stage1-test 的实际迁移账本为空且无 SaaS schema，但没有确认该 staging 结构与生产 pre-0009 baseline 的兼容性。
- Bot 命令、媒体类型/相册处理、广告编辑器、日历、经营报表、Queue consumer、隔离环境集成测试等与 V2.0 尚有差距。
- 以上项目不可标记 COMPLETE；生产和真实 Telegram 项需 BLOCKED/NOT TESTED，直到获得外部运行证据。

## 正在处理的问题

- workspace 切换 API 已有集成测试：覆盖多 tenant 列表、合法切换和 workspace 角色更新、越权拒绝、旧 session 撤销及未认证拒绝。隔离 schema、token 过期、旧 token 单 workspace 兼容和并发切换仍待验证。
- 生产 D1 pre-0009 schema baseline 仍未知；最近部署 workflow 的备份校验通过，记录显示 0018/0019 完成且无待应用 migration。0020-0024 未部署；邀请、SaaS 财务、完整订阅路由及管理员独立会话已有本地 SQLite/Hono 集成测试，但 Cloudflare staging schema/migration 验证仍待完成，再评估部署。

## 下一步

1. 继续补齐 SaaS 路由错误/并发边界和 workspace/plan lifecycle 行为测试；平台管理员独立认证现已实现，但需从基础搜索/停用视图扩展到计划书的订阅、付款审核及系统运维范围。
2. 确认 staging Worker 部署版本、stage D1 对应的代码/迁移基线及与仓库 production contract 的差异；只在证明隔离且基线兼容后，才考虑测试应用 0020-0024。当前未应用任何 Cloudflare migration。
3. 补齐 workspace schema/staging 测试、token 过期/旧 token 单 workspace 兼容及首次登录选择体验。
4. 后续每个增量执行全量本地门禁、更新审计/进度，并按用户既有授权提交推送；生产 Worker/migration 部署必须有明确的迁移前置验证和 workflow 证据。

## 外部配置需求（尚未获取/验证）

真实 Bot Token、Telegram 测试账号/频道、生产 schema 快照及可证明与仓库 migration baseline 匹配的隔离 staging。已发现名为 stage2-test 的 Worker 和 stage1-test D1，但未完成其发布版本/迁移基线核验；未读取任何 secret/变量值，也未访问业务数据。

## 最近 Git Commit

审计基线：`e982926`。`e79c423` 订阅 UI/API 集成 CI `46320840155` 与 Pages workflow `46320840168` 均成功（仅静态前端部署，Worker/API 未发布）。workspace 会话阶段 commit `2a59393` 的 CI/Pages/Worker runs `46314185703`、`46314185626`、`46314278773` 均 success。订阅阶段 commit `ea2a02d`、`873fcad` 的 CI runs `46315256452`、`46315470084` 均 success，文档 commit `720b790` 的 CI run `46315561118` success。原子权益提交 `ec855a8` 的 CI run `46316580523` success；SaaS ledger 提交 `140e9bf` 的 CI run `46316862269` success；订阅生命周期提交 `da72813` 的 CI run `46317053034` success；成员邀请提交 `6e907a6` 的 CI run `46318050406` success，相关 deploy-frontend `46318050490` 也 success，但未触发 Worker deploy。SaaS refund/adjustment/API 提交 `5b8a66a` 的 CI run `46318472970` success。平台管理员 API/UI 与订阅路由测试提交 `05309a3` 已推送 `main`，CI run `46319440057`、前端 Pages run `46319440066` 均 success；`https://telegram-ad-manager.pages.dev/platform-admin` 深层路由只读 HTTP 200。后端 `deploy-backend.yml` 仅手动触发，本次未触发 Worker/API 部署；新增后端 API 尚未在线上生效。0020-0023 均未应用到生产或 staging；管理员独立 session 迁移 0024 尚未发布或部署；Cloudflare staging 绑定/schema 只读核验见上文。
