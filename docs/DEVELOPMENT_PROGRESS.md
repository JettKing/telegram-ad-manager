# TG Ad Manager V2.0 开发进度

更新时间：2026-11-30（Asia/Shanghai）

## 当前阶段

**阶段三：SaaS 订阅/权益、Bot 关键入口与生产发布队列持续增量。现有四个功能增量（checkout 凭证 UI/API、Bot 菜单、订阅生命周期、Queue consumer）均已部署。backend run `46329993050` 与 Pages run `46329995842` 从同一 SHA `68782eba6b02cc516fb8808d594c6cb1c069417a` 成功发布；Worker version `4cac75e2-d622-4582-bb26-84244f999002`，Pages deployment `https://72bc4ac4.telegram-ad-manager.pages.dev`。预迁移备份 60 张表、integrity=ok，artifact `15337553543`；active migrations 无待执行项。部署后 `/health/ready` 200/ready、`blocking=[]`，未认证管理员订阅列表 401，正式 Pages 与部署 URL HTTP 200。当前无未部署的已完成前后端功能；项目整体仍 PARTIAL，真实 Telegram 用户登录、真实 Queue 消息/广告发布、真实凭证传输/收款及隔离 staging 验证未完成。**

审计报告：[`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md)

## 基线信息

- 仓库：`JettKing/telegram-ad-manager`
- 最新代码：`68782eba6b02cc516fb8808d594c6cb1c069417a`（`feat/v2-workspace-context`，已推送远程功能分支；与 `origin/main` 尚未合并）
- 本地工作分支：`feat/v2-workspace-context`
- workspace 会话阶段 commit `2a59393` 已推送 `main`；订阅阶段及本轮平台管理员独立认证已由 production Worker 部署（commit/runs 见本页末），0020–0024 已应用。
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
- `/platform-admin` 是现有 Mini App SPA 内的独立路径，不是独立部署应用；页面展示平台概览、用户及工作空间检索、平台审计、带二次确认的用户停用/恢复、SaaS checkout 审核、凭证私有预览和订阅生命周期管理。订阅延长/改计划/暂停/恢复/取消已由 backend 与 Pages workflow 部署；系统错误/API 日志和完整 SaaS 运维管理仍未完成。
- 管理员审查整改后重新执行全量门禁：`pnpm test`（23 文件/138 项及 finance/member/subscription 三套 SQLite/Hono integration）、`pnpm typecheck`、`pnpm lint`、`pnpm db:check`（active production migrations 0018–0024）、`pnpm cf:config:check`、`pnpm build`、`git diff --check` 与 route manifest JSON 校验均通过。所有结果仅为本地源码/SQLite fixture 验证，不构成真实 D1 行为或线上端到端证据。
- 本轮新增 `apps/web/src/SubscriptionPage.tsx`：从 SPA 导航及深链 `/subscription` 进入，展示当前 workspace 的 plan/status/周期、权益用量和可用计划/价格；提供受 `settings:write` 权限保护的人工 checkout 申请及带确认的期末取消，并展示订阅事件历史。新增 workspace-scoped checkout request API；页面跟踪待审核申请并避免重复提交。API client 覆盖 plans/overview/checkout requests/checkout/cancel/history；页面明确 checkout 不直接扣款。`manus-routes.json` 已同步实际导航页面。
- 订阅取消与 checkout rejection 会写入 `saas_platform_audit_events` 而非 `saas_subscription_events`；为避免 UI 历史遗漏，`ProductionSubscriptionRepository.history()` 现合并 workspace 范围内的取消/拒绝审计记录。SQLite/Hono fixture 覆盖 checkout request 状态和 workspace 隔离、审核/拒绝历史与 cancel event。
- 本轮最终本地门禁通过：`pnpm typecheck`、`pnpm lint`、`pnpm test`（23 个 Vitest 文件/138 项及 finance/member/subscription 三套 SQLite/Hono scripts）、`pnpm build`（生产 CSS 35.66 KB）、`pnpm db:check`（active 0018–0024）、`pnpm cf:config:check`、route manifest JSON 校验及 `git diff --check`。这些不构成浏览器 E2E、Cloudflare D1 schema 验收或 Worker/API 发布证据。

本轮只读审查发现重复提交和拒绝审核历史遗漏；已新增 workspace-scoped `/api/v1/subscription/checkouts` 列表，前端存在 pending 申请或无法读取申请状态时禁用新申请，并在历史接口中合并 `subscription.checkout_rejected` 审计事件。SQLite/Hono 断言与最终全量验证已通过。

### 2026-11-30 增量：平台管理员独立认证与生产部署

- 新增管理员 Telegram initData 专用入口，严格 5 分钟新鲜度并复用 Telegram 签名验证与 replay store；成功后仅当 Telegram ID 在服务端白名单时签发独立随机 bearer token，不调用普通用户 provisioning 或创建 workspace。
- 新增独立 D1 session repository 与 production migration `0024_platform_admin_sessions.sql`：session token 用 SHA-256 哈希落库；默认 30 分钟、上限 60 分钟，服务端逐请求校验 session 状态/到期/当前管理员白名单；登出即时撤销。权限 API、订阅付款审核、平台审计、用户停用/恢复、SaaS 财务端点均改为只接受独立管理员 session，workspace session 不再继承管理员权限。
- `/platform-admin` 改为使用独立 localStorage key 与管理员登录/me/logout API，不读取 workspace session。管理 UI 仍是同一 SPA 页面，且后台功能范围并未完成。
- `scripts/test-subscription-api.ts` 本地 Hono/SQLite 验证：无 workspace member 记录的已授权管理员可登录；普通 workspace token 被管理员端点拒绝；非白名单管理员登录拒绝；initData replay 被拒绝；session 只存哈希、到期和 logout revoke、生效 allowlist 变更及缺少普通 workspace `SESSION_SECRET` 的独立登录行为均被验证；平台用户停用审计与防止管理员停用自身仍通过。 补充覆盖篡改 initData 的签名拒绝和超过 5 分钟的过期拒绝。
- 生产 migrations 0020–0024 已通过 `deploy-backend.yml` 成功应用至 D1 `tg-ad-manager`（run `46322223502`）；该 run 先导出并校验备份，随后部署 Worker。首次发布后发现管理员 allowlist 未配置，已添加 GitHub production secret `PLATFORM_ADMIN_TELEGRAM_IDS` 并修复发布流程保证每次同步；run `46322725618` 成功更新 Worker secret 并重新发布。真实 Telegram Mini App 登录仍需外部账号实测。

### 2026-11-30 增量：平台管理员 SaaS checkout 审核队列

- 新增独立管理员保护的 `GET /api/v1/admin/subscriptions/checkouts?status=pending|all&limit=...` 队列，返回申请、workspace/tenant 与申请人信息；不暴露原始凭证对象路径。页面支持待审/全部筛选、必填审核备注；批准前要求操作者确认已在系统外核账，再调用既有审核/激活/账本/审计事务；驳回同样要求备注。checkout 凭证上传/私有预览已由后续增量补充并部署；该流程不代表真实收款或支付网关处理。
- `scripts/test-subscription-api.ts` 新增队列授权、workspace/tenant/申请人信息、pending/all 筛选、非法过滤参数及审核后状态断言。该增量没有新增数据库迁移。
- checkout 队列代码 commit `5fee120a8debc75ce3d8fa42406070e26f6d635b` 已推送并部署；CI `46323532050`、Pages `46323532100`、生产 backend `46323538996` 均 success。只读生产核验：Pages HTTP 200；Worker `/health/ready` HTTP 200、`ready=true`、`blocking=[]`；未登录 checkout 队列拒绝并返回 `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`。一次临时 Cloudflare 403/1010 后重试成功，不把该异常视为稳定故障。
- 本地门禁通过：专项 SQLite/Hono subscription API integration、`pnpm typecheck`、`pnpm build`、全量 `pnpm test`（23 个 Vitest 文件/138 项及 finance/member/subscription SQLite/Hono scripts）、`pnpm db:check`（active production migrations 0018–0024）、`pnpm cf:config:check`、route manifest JSON 校验和 `git diff --check`。凭证上传/预览已在后续 commit `7130295` 部署；真实 Telegram 登录、真实凭证文件上传/下载、订阅收付款 E2E 与 staging compatibility 仍未完成。

### 2026-11-30 增量：Bot workspace 数据命令与后端发布

- 新增 `/channels`、`/orders`、`/media`、`/plan`、`/account`；所有查询使用 production schema，并以发送者 Telegram ID 解析活跃 workspace membership。多 workspace 用户必须显式选择编号，不默认切换空间；`/account` 支持分页并保持跨页编号稳定。
- 按 Bot 侧权限最小化数据：非 `finance:read` 用户看不到订单金额/付款状态，也不能由状态文案侧推付款结果；媒体回复不暴露 file ID、caption 或内部主键；`/plan` 只读订阅权益并明确 Bot 不收款。D1 临时错误会释放 update 并返回 503，以便 Telegram 重试。
- Bot command 与 webhook 测试覆盖身份解析、活跃 membership 过滤、workspace scope、分页、财务字段隐藏、媒体隐私、空列表与 D1 故障区分及可重试行为。全量门禁通过：`pnpm test`（24 个 Vitest 文件/150 项及 finance/member invitation/subscription 三个 SQLite/Hono 集成脚本）、`pnpm typecheck`、`pnpm build`、`pnpm lint`、`pnpm db:check`、`pnpm cf:config:check`、`git diff --check`。
- commit `2c2e5d30fac96fbf5bf78164b9c2b447e492a7cc`（`feat(bot): add workspace-scoped data commands`）已推送 `main`。CI `46325606589` 与 backend `46325612659` 均 success。backend 日志确认先导出生产 D1（60 张表，integrity=ok，备份时迁移账本含 0018/0019），验证并上传 artifact `production-d1-pre-migration-46325612659`（artifact ID `15335259998`）；随后 active migration apply 报告 `No migrations to apply`（两次），再以 Wrangler 发布 Worker，version ID `75317f2e-68b3-41fd-afac-c89887312922`，并同步 `PLATFORM_ADMIN_TELEGRAM_IDS` secret、核验 Bot 身份为预期的 `@TGAdOpsBot`。迁移账本只证明本次无待执行 active migrations，不代表验证了 pre-0009 schema baseline。
- 生产只读探针：Worker `/health/ready` HTTP 200、`ready=true`、`blocking=[]`；未认证 checkout 审核队列 HTTP 401 / `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`；Pages 首页 HTTP 200。部署、健康探针及未认证拒绝都不等于真实 Telegram 用户登录、付款凭证上传/审核、staging compatibility 或完整业务 E2E 验收。

## 部分完成 / 发现的阻断

- 新生产会话已将 tenant/workspace 纳入签名 payload；服务端授权查询按该 workspace 的活跃成员关系约束。新增 `/api/v1/workspaces`、`POST /api/v1/workspaces/select` 与 Mini App 下拉选择器，切换时签发新会话并撤销旧会话。首次登录仍以默认空间进入后可切换。
- 当前生产 Worker 已包含本轮订阅及管理员认证 API，Production D1 已应用 0020–0024；Worker URL 为 `https://tg-ad-manager-api.huaaplus.workers.dev`。线上 `/health/ready` 返回 HTTP 200、`ready=true`、`blocking=[]`；管理员未认证 `/me` 与 overview 返回预期 401，空 initData 登录返回 `INIT_DATA_REQUIRED` 400（不再触发 allowlist 未配置 503；仅为配置路径探针，不代表任一管理员真实登录已通过）。未在 Telegram 内完成真实 initData 登录；Pages 已指向该 Worker。
- staging 只读核验曾发现 stage2-test Worker 绑定的 D1 迁移账本为空且没有 SaaS 表，另一 isolated-migration D1 不是其绑定库；该历史核验不代表生产 D1。当前生产 run `46322223502` 已将 0020–0024 全部应用成功；staging compatibility 仍未核验。
- `monthly_orders` 已在 production API 建单事务内完成余额检查/用量记录/订单写入；`max_channels` 已在生产频道 upsert 的 D1 batch 中执行限额；`max_members` 已覆盖活跃成员恢复和 pending 邀请预留/接受。SQLite 验证上限和失败回滚。订单规则：成功建单计一次，退款/取消不返还，建单失败不计用量。
- Checkout 审核的申请状态、订阅替换、唯一 checkout event、SaaS 收入 ledger 与审计已放在 D1 batch；退款/调整分录+平台审计也按批处理并以唯一幂等键防重，退款有余额检查；管理 summary 返回按币种净收入及每日趋势。取消状态+审计、到期状态+生命周期事件+FREE 回落也按 workspace 分批原子处理；SQLite trigger 注入失败时验证整批回滚。`/subscription` workspace UI 与相关 Hono 路由 fixture 已本地实现；独立管理员认证、订阅 API 和 `/subscription` 页面已部署；staging 兼容性和真实业务 E2E 仍待验收。
- 平台管理员认证现已独立于工作区会话，独立会话迁移与 API 已部署且白名单已配置；checkout 审核队列、付款凭证审查及订阅人工延长/调整/暂停/恢复/取消已上线并有本地 Hono/SQLite 覆盖。真实 Mini App initData 登录尚需外部验收；完整用户详情、系统监控/API 错误日志等仍未完成。
- 生产 D1 的早期 schema baseline 不在仓库；Cloudflare stage1-test 的实际迁移账本为空且无 SaaS schema，但没有确认该 staging 结构与生产 pre-0009 baseline 的兼容性。
- Bot 的 `/start`、`/app`、`/help` 及五个 workspace 数据命令已实现/部署，私聊命令菜单已由生产 workflow 注册；仍需补齐通知闭环、媒体类型/相册完整闭环、广告编辑器、日历、经营报表、Queue consumer 和隔离环境集成测试等 V2.0 目标。
- 以上项目不可标记 COMPLETE；生产和真实 Telegram 项需 BLOCKED/NOT TESTED，直到获得外部运行证据。

## 正在处理的问题

- workspace 切换 API 已有集成测试：覆盖多 tenant 列表、合法切换和 workspace 角色更新、越权拒绝、旧 session 撤销及未认证拒绝。隔离 schema、token 过期、旧 token 单 workspace 兼容和并发切换仍待验证。
- 生产 D1 pre-0009 schema baseline 仍未知；虽然 workflow 的生产备份校验通过且 active migrations 0020–0024 已成功应用，staging 副本尚未用于独立重建验证该历史 baseline。

## 下一步

1. SaaS checkout 凭证上传/私有管理员预览及订阅人工生命周期已提交、部署并通过本地集成测试；继续补系统运维视图与关键操作生产验证。
2. 继续核实 staging Worker/D1 对应的代码/迁移基线与生产 contract 差异；生产 0020–0024 已部署，staging 只读账本为空且兼容性仍未知。
3. 补齐 workspace schema/staging 测试、token 过期/旧 token 单 workspace 兼容及首次登录选择体验；继续推进媒体/相册、广告编辑器、日历、经营报表和队列消费者。
4. 后续每个增量执行全量本地门禁、更新审计/进度，并按用户既有授权提交推送；生产 Worker/migration 部署必须有明确的迁移前置验证和 workflow 证据。

## 外部配置需求（尚未获取/验证）

真实 Telegram 测试账号/频道、staging D1/Worker 与生产 schema 历史快照的隔离兼容验证仍需完成。Bot 身份已由生产部署流程核验；运行 secrets 已在 Worker configured，不读取其值。

## 最近 Git Commit

最近发布记录：代码 commit `6a326c8545549f2aeb2ff62459653b90269eac21` 推送 main；CI `46322210984`、Pages `46322210945`、生产 backend `46322223502` 均 success。`46322223502` 应用 production D1 migrations 0020–0024、导出并校验预迁移备份、发布 Worker `https://tg-ad-manager-api.huaaplus.workers.dev`（version `0d1747df-123a-4fd3-a319-ddc74ac7a285`）。首次发布后线上管理员端点提示白名单未配置，修复 workflow 并将 allowlist 存为 GitHub production secret；commit `e0cef8b66b73029264be5e77f4a5f8d822003b13` 的 CI `46322725645` 与第二次 backend run `46322725618` 均 success，后者同步 `PLATFORM_ADMIN_TELEGRAM_IDS` 并再次发布。只读线上验证：`/health/ready` HTTP 200、`ready=true`、`blocking=[]`；无 session 管理员 `/me`/overview 为 401、无 initData login 为 400 `INIT_DATA_REQUIRED`（不是此前的配置缺失 503，但不构成真实 Telegram 登录 E2E）。历史 commit/run 记录可从 GitHub Actions 检索。


### 最新发布：平台管理员 checkout 审核队列

代码 commit `5fee120a8debc75ce3d8fa42406070e26f6d635b` 已推送 `main`；CI run `46323532050`、Pages run `46323532100`、生产 backend run `46323538996` 均成功。Worker `https://tg-ad-manager-api.huaaplus.workers.dev` readiness 为 HTTP 200/ready，未登录 checkout 队列按预期返回 `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`；Pages 首页 HTTP 200。


### 2026-11-30 增量：SaaS 订阅付款凭证上传与管理员私有预览（已部署）

- 接通已有 `saas_checkout_requests.proof_object_key` / `payment_reference` 字段：workspace `settings:write` 用户仅可为本 workspace 待审 checkout 上传 JPG/PNG/WebP/PDF（1B–10MB），可替换待审凭证；R2 object key 不返回客户端。对象路径与自定义 metadata 使用 SaaS 专属用途标记，和广告订单凭证 metadata 区分。
- 上传元数据绑定采用 workspace-scoped 条件更新，并与 `subscription.checkout_proof_uploaded` D1 审计记录同批提交；并发或已审核申请冲突时清理新上传的 R2 对象。替换旧凭证在绑定成功后清理旧对象；清理异常只记录 request ID/error，不泄露 object key。
- 新增平台管理员独立 session 保护的凭证私有预览 endpoint，响应 `private, no-store` 且不暴露对象路径；平台页增加预览按钮。订阅页为待审申请增加凭证上传/替换和付款参考号输入；明确“凭证不是到账证明”，批准仍需系统外核账，不自动处理真实支付。
- `scripts/test-subscription-api.ts` 使用 SQLite + Hono + 内存 R2 实测：上传和 reference 显示、cross-workspace 上传拒绝及对象补偿、workspace 会话不能读取凭证、管理员私有预览/no-store、已审核请求不可再上传及审计失败时 D1 回滚/R2 cleanup。无需新增 migration（使用当前 checkout schema 既有字段）。
- commit `713029571886bfa6ed733af93f986ced7bdb7cd6` 已推送功能分支并由 backend run `46326678695` 成功部署。生产预迁移备份已导出、校验并上传 artifact `15336660167`；active migration apply 两次均为 `No migrations to apply`（本增量无新增 migration）；Worker version `8efa95d1-abae-45ea-8e1a-a26bf7fa555b`。`/health/ready` 只读为 200/ready，未认证管理员 checkout 列表和凭证预览均为 401 `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`。这些证据不等于真实 R2 上传/下载、管理员 Telegram 登录或收付款 E2E。

### 2026-11-30 增量：Bot 私聊命令菜单注册（已部署）

- 添加共享命令清单（`/start`、`/app`、`/help`、`/channels`、`/orders`、`/media`、`/plan`、`/account`）、通过 Telegram `setMyCommands` 注册私聊菜单的安全脚本，以及覆盖命令集合/请求范围/失败 fail-closed 的测试。生产 backend workflow 在 Bot identity 核验后执行注册，不输出 token。
- commit `a1181adf4b0f40aa886c75521f22bb16d1ee91c3` 已推送功能分支；全量门禁通过：25 个 Vitest 文件/152 项、finance/member invitation/subscription 三套 SQLite/Hono 集成脚本、typecheck、build、lint、db:check、Cloudflare config check 和 `git diff --check`。
- backend run `46327201667` 成功：生产预迁移备份校验并上传 artifact `15336775299`；active migrations 无待应用项；Worker version `37313c37-d4e5-4131-b429-604510c71e4a`；Telegram Bot identity 核验成功，`setMyCommands` 返回成功并完成私聊菜单注册。无独立 Telegram 客户端真实用户验收，通知、媒体/相册及业务发布闭环仍未完成。

### 2026-11-30 增量：平台管理员 SaaS 订阅人工生命周期（已部署）

- 新增独立平台管理员保护的当前/全部 SaaS 订阅列表和人工操作 API，支持延长 1–3650 天、变更为已启用计划、暂停、恢复（包括撤销期末取消）与立即取消。操作需要 1–500 字原因，订阅事件和平台审计与条件更新在同一 D1 batch；校验过期/无效状态、FREE 不可取消、同计划变更、计划/时长边界，并用原 `updated_at` 做乐观并发控制。
- `/platform-admin` 加入筛选及操作面板；各动作须填原因，操作前二次确认，立即取消文案明确不等于退款。付款凭证行的旧“当前不可预览”提示已修正。UI 显示恢复按钮也覆盖已安排期末取消的 active 订阅。
- 扩展 `scripts/test-subscription-api.ts`，覆盖管理员/工作区/未认证隔离、列表与非法筛选、延长、改计划、FREE 取消保护、暂停/恢复/解除期末取消、取消后状态、原因/天数/计划边界、并发冲突，以及事件表或平台审计写入失败时整批回滚。无新增 migration。
- 本地全量门禁已通过：25 个 Vitest 文件/152 项、finance/member invitation/subscription 三套 SQLite/Hono 集成脚本、typecheck、lint、build、db:check（active production 0018–0024）、Cloudflare config check、`git diff --check`。代码 commit `06424bd7f7119bdb4fb12d184bfc58e822eb6896` 已推送 `feat/v2-workspace-context`。backend run `46328357054` 成功，生产 D1 备份验证 60 张表、integrity=ok，artifact `15336554539`；active migration apply 两次均报告 `No migrations to apply`（无新增 migration）；Worker version `7ed68c7f-3240-400c-92b5-5d21af1107cf`。Pages run `46328360232` 成功，部署 URL `https://343b4212.telegram-ad-manager.pages.dev`，生产静态 bundle 包含生命周期 UI 文案。
- 部署后只读探针在初次访问遇 Cloudflare 1010，重试后 Worker `/health/ready` HTTP 200、`ready=true`、`blocking=[]`；未认证订阅列表 HTTP 401 / `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`；Pages 首页与发布 bundle HTTP 200。独立未认证 lifecycle POST 探针仍被 1010 拦截，未将此项记作生产 API 401 验收；本地 Hono/SQLite 覆盖仍通过。以上不等于真实 Telegram 登录、真实凭证上传下载、真实收付款或 staging compatibility 验收。


### 2026-11-30 增量：生产发布 Cloudflare Queue consumer（已部署）

- 发现 `wrangler.production.jsonc` 只有发布 Queue producer，没有注册 consumer；Worker 也只有五分钟 Cron 入口。补齐 Wrangler consumer 配置（batch 10、最多重试 5 次）、Worker `queue()` handler 与 Cron 对 due task 的消息派发。Cron 仍保留 D1 轮询，作为 Queue 未配置/派发失败/消息延迟时的恢复路径。
- `ProductionPublishRepository.claimTaskById()` 对单一消息 taskId 按 `status='queued'`、`available_at<=now` 和原 `attempts` 条件原子认领；重复消息/被 Cron 先认领/尚未到期的消息安全 ack，不会重放发布。有效任务复用原发布进度持久化、Telegram 不确定结果保护、retry/dead-letter 及 lease fencing。缺少执行依赖或处理异常时 Queue 消息按 60 秒延迟重试；畸形 poison message 记录并 ack。
- 新增 `tests/production-queue-worker.test.ts` 覆盖畸形消息 ack、缺少依赖 retry、重复/未到期认领 no-op；`tests/production-publishing.test.ts` 覆盖 due dispatch、taskId + attempt 条件认领与查询。无 schema/migration 变更。
- 本地完整门禁通过：26 个 Vitest 文件/157 项，finance/member invitation/subscription 三套 SQLite/Hono 集成，`pnpm typecheck`、`pnpm lint`、`pnpm build`、`pnpm db:check`（生产 active 0018–0024）、`pnpm cf:config:check`、Wrangler dry-run 与 `git diff --check`。功能 commit `94227f4` 已推送；首次 backend run `46329279876` 在测试阶段发现管理员 session 固定时间过期竞态，未进入 build/备份/迁移/部署；测试修复 commit `68782eb` 改为运行时签发 60 分钟 session，针对性集成和全量测试通过。
- 原 backend run [`46329498103`](https://github.com/JettKing/telegram-ad-manager/actions/runs/46329498103) 已将 Queue consumer 部署至生产；为按用户要求统一版本，从同一 SHA `68782eba6b02cc516fb8808d594c6cb1c069417a` 再次触发 backend run [`46329993050`](https://github.com/JettKing/telegram-ad-manager/actions/runs/46329993050) 与 Pages run [`46329995842`](https://github.com/JettKing/telegram-ad-manager/actions/runs/46329995842)，两者均 success。统一 backend 预迁移备份校验 60 张表、integrity=ok，ledger 报告 0018/0019，artifact [`15337553543`](https://github.com/JettKing/telegram-ad-manager/actions/runs/46329993050/artifacts/15337553543)；active migration apply 两次均 `No migrations to apply`；Worker version `4cac75e2-d622-4582-bb26-84244f999002`；Bot identity 与私聊菜单注册成功。Pages 部署 URL 为 `https://72bc4ac4.telegram-ad-manager.pages.dev`，正式 `https://telegram-ad-manager.pages.dev/` 与该部署 URL 均 HTTP 200。无前端/后端功能代码未部署。
- 统一部署后只读探针：`/health/ready` HTTP 200，`ready=true`、`blocking=[]`；未认证 `GET /api/v1/admin/subscriptions?status=all` HTTP 401 / `PLATFORM_ADMIN_SESSION_UNAUTHORIZED`。未投递真实生产广告任务，故 Queue 真实投递/消费和 Telegram 真实发布仍未验收；真实用户登录、凭证传输、真实收款、staging compatibility 与 pre-0009 schema baseline 仍待完成。
