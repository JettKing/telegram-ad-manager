# TG Ad Manager V2.0 开发进度

更新时间：2026-11-30（Asia/Shanghai）

## 当前阶段

**阶段三：SaaS 订阅/权益 — workspace 级 migration、仓储和订阅路由已实现；全量本地门禁通过。统一权益门禁、独立平台管理后台、并发/事务加固和隔离 staging 验证仍未完成；0020 尚未部署。**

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
- workspace 变更后本地门禁实跑通过：`pnpm typecheck`、`pnpm lint`、`pnpm db:check`、`pnpm test`（23 个测试文件、136 项）、`pnpm build`、`pnpm cf:config:check` 和 `git diff --check`。SQLite finance/subscription integration fixture 通过；新增 `tests/workspace-api.test.ts` 的 4 项 Hono 路由/D1 fixture 集成测试通过。实际 lint 命令当前为 TypeScript no-emit 检查。
- 为 SaaS 会员单独建立 `saas_*` / `workspace_subscription_*` schema，支持 FREE/PRO/BUSINESS 月年价格、计划权益、workspace 订阅唯一约束、checkout 幂等范围、审计事件和 usage 计量表；迁移不依赖不确定的 pre-0009 表结构。
- 新增 `ProductionSubscriptionRepository`：workspace-scoped plans/overview、免费版兜底、checkout 幂等/冲突、取消订阅、历史查询、白名单审核、到期扫描及 usage 额度记录。`app.ts` 本地连接 production contract 路由，并以 `PLATFORM_ADMIN_TELEGRAM_IDS` 独立校验平台审核员 Telegram ID（不依赖 workspace 管理角色）；取消/审核动作写入平台审计事件。
- SQLite 生命周期 fixture 实际应用 0020 并验证 FREE 初始化与 workspace 隔离、checkout 幂等和冲突、审核激活 PRO、取消到期后恢复 FREE、月订单用量事件幂等及超限拒绝；migration 新增平台管理审计表。全量测试、typecheck、lint、migration check、build、Cloudflare config check、diff check 均通过。

## 部分完成 / 发现的阻断

- 新生产会话已将 tenant/workspace 纳入签名 payload；服务端授权查询按该 workspace 的活跃成员关系约束。新增 `/api/v1/workspaces`、`POST /api/v1/workspaces/select` 与 Mini App 下拉选择器，切换时签发新会话并撤销旧会话。首次登录仍以默认空间进入后可切换。
- 当前已部署 Worker 尚未包含这些本地改动，生产订阅路由仍不可用。0020 尚未部署；在缺少 Cloudflare staging D1/schema 验证时不会触发生产 migration。生产路由新增逻辑尚无 Hono+D1 production fixture 集成测试。
- 已将 `monthly_orders` 前置检查及成功建单后的 usage 记录接入 production/legacy API，将 `max_channels` 接入频道绑定，并在 SQLite 验证 `max_channels`、`max_members` 上限。计量规则：仅成功创建订单计一次，取消/退款不返还；建单失败不计用量。由于实体创建和订阅用量写入尚非同一事务，并发订单仍可能越额；成员创建入口尚未实现，成员数权益暂仅在 repository 可验证。
- Checkout 审核和订阅切换仍需针对 D1 原子性/并发竞态加固及专项测试；当前审核流程多次写入并非原子事务，禁止据此直接启用生产收费闭环。SaaS 订阅收入独立账务 ledger 尚未实现。
- 独立超级管理员后台及生产授权闭环未完成。
- 生产 D1 的早期 schema baseline 不在仓库；本次未核实真实 D1 migration ledger/结构。
- Bot 命令、媒体类型/相册处理、广告编辑器、日历、经营报表、Queue consumer、隔离环境集成测试等与 V2.0 尚有差距。
- 以上项目不可标记 COMPLETE；生产和真实 Telegram 项需 BLOCKED/NOT TESTED，直到获得外部运行证据。

## 正在处理的问题

- workspace 切换 API 已有集成测试：覆盖多 tenant 列表、合法切换和 workspace 角色更新、越权拒绝、旧 session 撤销及未认证拒绝。隔离 schema、token 过期、旧 token 单 workspace 兼容和并发切换仍待验证。
- 生产 D1 pre-0009 schema baseline 仍未知；最近部署 workflow 的备份校验通过，记录显示 0018/0019 完成且无待应用 migration。0020 未部署；需先完成订阅写事务加固、路由集成测试、统一门禁和隔离 staging 验证，再评估部署。

## 下一步

1. 为订阅审核激活/降级、usage 计量及订单/频道权益门禁补齐 D1 原子性和并发幂等测试，增加 production contract 路由集成 fixture。
2. 进一步原子化订单创建+月额度消费、频道绑定+频道额度校验；补上可审计的成员邀请/新增入口并接入 `max_members`，单独记录 SaaS 订阅收入。
3. 完成独立平台管理员后台（服务端白名单已在本地审核路由启用，但无独立管理 UI）及全量审计体验。
4. 取得隔离 Cloudflare staging D1/Worker，验证实际 schema、应用 migration、部署及 smoke test；缺少 staging 时不应用 0020 到 production。
5. 并行补齐 workspace schema/staging 测试、token 过期/旧 token 单 workspace 兼容及首次登录选择体验。
6. 完成上述阶段后再运行回归、更新审计并按用户授权提交/推送；独立评估后才手动触发生产 Worker migration/deploy。

## 外部配置需求（尚未获取/验证）

真实 Bot Token、Telegram 测试账号/频道、Cloudflare staging D1/Worker/R2/Queues/Cron 环境、GitHub Actions 当前 workflow 状态及生产 schema 快照。本轮未查看或读取任何真实密钥。

## 最近 Git Commit

审计基线：`e982926`。阶段二 commit `2a59393` 已推送 `main`，CI run `46314185703`、Pages run `46314185626`、Worker run `46314278773` 均 success；Pages/API `/health` 曾只读返回 HTTP 200。订阅阶段提交 `ea2a02d`（workspace 订阅 schema/repository/API）与 `873fcad`（频道/月订单权益门禁）已推送 `main`，对应 CI runs `46315256452` 和 `46315470084` 均 success。Pages workflow 因本次未改动 `apps/web/**` 或其依赖路径未触发；未手动运行 Worker deploy，因此 0020 尚未应用到生产。生产 D1 pre-0009 baseline 和 staging schema 均未独立验证。
