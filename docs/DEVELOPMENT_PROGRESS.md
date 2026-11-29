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
- workspace 变更后本地门禁实跑通过：`pnpm typecheck`、`pnpm lint`、`pnpm db:check`、`pnpm test`（23 个测试文件、138 项）、`pnpm build`、`pnpm cf:config:check` 和 `git diff --check`。SQLite finance/subscription integration fixture 通过；新增 `tests/workspace-api.test.ts` 的 6 项 Hono 路由/D1 fixture 集成测试通过。实际 lint 命令当前为 TypeScript no-emit 检查。
- 为 SaaS 会员单独建立 `saas_*` / `workspace_subscription_*` schema，支持 FREE/PRO/BUSINESS 月年价格、计划权益、workspace 订阅唯一约束、checkout 幂等范围、审计事件和 usage 计量表；迁移不依赖不确定的 pre-0009 表结构。
- 新增 `ProductionSubscriptionRepository`：workspace-scoped plans/overview、免费版兜底、checkout 幂等/冲突、取消订阅、历史查询、白名单审核、到期扫描及 usage 额度记录。`app.ts` 本地连接 production contract 路由，并以 `PLATFORM_ADMIN_TELEGRAM_IDS` 独立校验平台审核员 Telegram ID（不依赖 workspace 管理角色）；取消/审核动作写入平台审计事件。
- SQLite 生命周期 fixture 实际应用 0020/0021 并验证 FREE 初始化与 workspace 隔离、checkout 幂等和冲突、审核激活 PRO、重复审核幂等、取消到期后恢复 FREE、月订单用量事件幂等及超限拒绝；也实测生产订单与额度同批提交（超限不落单、写订单失败时额度/creative 回滚）及频道数上限原子 upsert。新增独立 `saas_financial_ledger_entries`，审核通过的订阅 charge 与订阅激活、事件及审计在同一 D1 batch；SQLite 断言金额/币种/来源关联及唯一性。
- `workspace-api.test.ts` 扩展到 6 项：验证独立 platform Telegram-ID 白名单 gate 不依赖 workspace 管理角色，workspace owner 不在白名单会被拒绝；审计路由闭环仍有 SQLite fixture 覆盖缺口。专项 SQLite/typecheck/migration 检查通过；全量回归/build 在本增量之后仍需重跑。

## 部分完成 / 发现的阻断

- 新生产会话已将 tenant/workspace 纳入签名 payload；服务端授权查询按该 workspace 的活跃成员关系约束。新增 `/api/v1/workspaces`、`POST /api/v1/workspaces/select` 与 Mini App 下拉选择器，切换时签发新会话并撤销旧会话。首次登录仍以默认空间进入后可切换。
- 当前已部署 Worker 尚未包含这些改动，生产订阅路由仍不可用。0020/0021 尚未部署；在缺少 Cloudflare staging D1/schema 验证时不会触发生产 migration。production API 尚未用完整 Hono+真实 SQLite schema 覆盖 plans/overview/checkout 等端到端路由。
- `monthly_orders` 已在 production API 建单事务内完成余额检查/用量记录/订单写入；`max_channels` 已在生产频道 upsert 的 D1 batch 中执行限额；SQLite 验证上限和失败回滚。规则：成功建单计一次，退款/取消不返还，建单失败不计用量。成员新增入口尚未实现，`max_members` 目前只有 repository 限额测试。
- Checkout 审核的申请状态、订阅替换、唯一 checkout event、SaaS 收入 ledger 与审计已放在 D1 batch；重复审核和唯一收入分录测试通过。取消状态+审计、到期状态+生命周期事件+FREE 回落也按 workspace 分批原子处理；SQLite trigger 注入失败时验证整批回滚。ledger 当前只覆盖人工审核确认的 subscription charge；退款/调整入账、独立管理 API/UI 仍未实现。
- 独立超级管理员后台及生产授权闭环未完成。
- 生产 D1 的早期 schema baseline 不在仓库；本次未核实真实 D1 migration ledger/结构。
- Bot 命令、媒体类型/相册处理、广告编辑器、日历、经营报表、Queue consumer、隔离环境集成测试等与 V2.0 尚有差距。
- 以上项目不可标记 COMPLETE；生产和真实 Telegram 项需 BLOCKED/NOT TESTED，直到获得外部运行证据。

## 正在处理的问题

- workspace 切换 API 已有集成测试：覆盖多 tenant 列表、合法切换和 workspace 角色更新、越权拒绝、旧 session 撤销及未认证拒绝。隔离 schema、token 过期、旧 token 单 workspace 兼容和并发切换仍待验证。
- 生产 D1 pre-0009 schema baseline 仍未知；最近部署 workflow 的备份校验通过，记录显示 0018/0019 完成且无待应用 migration。0020/0021 未部署；需完成路由集成测试、统一门禁和隔离 staging 验证，再评估部署。

## 下一步

1. 为 plans/overview/checkout/admin review/cancel 增加完整 production contract SQLite 路由 fixture，并继续验证 D1 并发幂等语义。
2. 补上可审计的成员邀请/新增入口并原子接入 `max_members`；扩展 SaaS ledger 的退款/调整分录和收入统计 API。
3. 完成独立平台管理员后台（服务端白名单已在本地审核路由启用，但无独立管理 UI）及全量审计体验。
4. 取得隔离 Cloudflare staging D1/Worker，验证实际 schema、应用 migration、部署及 smoke test；缺少 staging 时不应用 0020/0021 到 production。
5. 并行补齐 workspace schema/staging 测试、token 过期/旧 token 单 workspace 兼容及首次登录选择体验。
6. 完成上述阶段后再运行回归、更新审计并按用户授权提交/推送；独立评估后才手动触发生产 Worker migration/deploy。

## 外部配置需求（尚未获取/验证）

真实 Bot Token、Telegram 测试账号/频道、Cloudflare staging D1/Worker/R2/Queues/Cron 环境、GitHub Actions 当前 workflow 状态及生产 schema 快照。本轮未查看或读取任何真实密钥。

## 最近 Git Commit

审计基线：`e982926`。workspace 会话阶段 commit `2a59393` 的 CI/Pages/Worker runs `46314185703`、`46314185626`、`46314278773` 均 success。订阅阶段 commit `ea2a02d`、`873fcad` 的 CI runs `46315256452`、`46315470084` 均 success，文档 commit `720b790` 的 CI run `46315561118` success。原子权益提交 `ec855a8` 的 CI run `46316580523` success；SaaS ledger 提交 `140e9bf` 的 CI run `46316862269` success；这两次 push 均未触发 Pages/Worker deploy。当前本地未提交增量为取消/到期订阅事务加固。0020/0021 均未应用到生产。生产 D1 pre-0009 baseline 和 staging schema 尚未独立验证。
