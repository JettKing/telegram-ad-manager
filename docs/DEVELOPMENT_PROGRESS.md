# TG Ad Manager V2.0 开发进度

更新时间：2026-11-30（Asia/Shanghai）

## 当前阶段

**阶段二：身份认证及多租户 — workspace 会话绑定与显式切换、路由级集成测试完成；隔离 schema/staging 验证待做。**

审计报告：[`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md)

## 基线信息

- 仓库：`JettKing/telegram-ad-manager`
- 审计克隆 HEAD：`e982926`（浅克隆 `main`）
- 本地工作分支：`feat/v2-workspace-context`
- 开始阶段时工作树干净；之后在该功能分支新增审计/进度文档，并修改身份 API、生产会话服务、Mini App 和测试；未改动生产数据库或线上环境。
- 审计环境没有访问 Cloudflare、GitHub Actions 运行记录或真实 Telegram 生产资源。

## 已完成

- 读取附件 V2.0 任务书全篇并对照仓库。
- 检查仓库结构、当前分支、HEAD、测试、迁移、前后端和部署文档。
- 建立 `docs/PROJECT_AUDIT.md`，记录按模块的 COMPLETE/PARTIAL/MISSING/BROKEN/BLOCKED 判断、证据路径、风险、优先级和外部验证边界。
- workspace 变更后本地门禁实跑通过：`pnpm typecheck`、`pnpm lint`、`pnpm db:check`、`pnpm test`（136 项）、`pnpm build`、`pnpm cf:config:check` 和 `git diff --check`。SQLite finance integration fixture 通过；新增 `tests/workspace-api.test.ts` 的 4 项 Hono 路由/D1 fixture 集成测试通过。实际 lint 命令当前为 TypeScript no-emit 检查。

## 部分完成 / 发现的阻断

- 新生产会话已将 tenant/workspace 纳入签名 payload；服务端授权查询按该 workspace 的活跃成员关系约束。新增 `/api/v1/workspaces`、`POST /api/v1/workspaces/select` 与 Mini App 下拉选择器，切换时签发新会话并撤销旧会话。首次登录仍以默认空间进入后可切换。
- 生产订阅路由当前明确返回 `SUBSCRIPTION_SCHEMA_NOT_CONFIGURED`。
- 独立超级管理员后台及生产授权闭环未完成。
- 生产 D1 的早期 schema baseline 不在仓库；本次未核实真实 D1 migration ledger/结构。
- Bot 命令、媒体类型/相册处理、广告编辑器、日历、经营报表、Queue consumer、隔离环境集成测试等与 V2.0 尚有差距。
- 以上项目不可标记 COMPLETE；生产和真实 Telegram 项需 BLOCKED/NOT TESTED，直到获得外部运行证据。

## 正在处理的问题

- workspace 切换 API 已有集成测试：覆盖多 tenant 列表、合法切换和 workspace 角色更新、越权拒绝、旧 session 撤销及未认证拒绝。隔离 schema、token 过期、旧 token 单 workspace 兼容和并发切换仍待验证。
- 核查当前生产 D1 schema 的前置基线需要有效备份/只读快照；在未经明确生产变更授权时不执行线上 migration。

## 下一步

1. 在隔离 SQLite/D1 fixture 上验证生产 schema contract，并检查新会话 token 过期、旧 token 单 workspace 兼容、并发切换和首次登录选择体验；不得对线上生产库直接测试。
2. 获取 staging 环境后对 workspace 路由与 schema 做外部集成验证；目前没有可用 staging 凭证/环境。
3. 随后实现生产 workspace 级订阅/权益服务与独立平台管理员授权/后台；legacy `SubscriptionRepository` 是 tenant scoped，不能直接视为符合计划书的 workspace 授权模型。生产 D1 的 pre-0009 baseline 未知，因此新增 production migration 应保持增量并用隔离 schema 验证，避免假定未核实的历史表结构。
4. 每一阶段更新本文件和审计状态，并执行回归测试/构建；达到明确阶段验收后再按项目要求提交。

## 外部配置需求（尚未获取/验证）

真实 Bot Token、Telegram 测试账号/频道、Cloudflare staging D1/Worker/R2/Queues/Cron 环境、GitHub Actions 当前 workflow 状态及生产 schema 快照。本轮未查看或读取任何真实密钥。

## 最近 Git Commit

审计基线：`e982926`（仓库 HEAD）。本轮尚未创建 Git commit；工作树包含审计文档、workspace 会话切换实现及新增路由集成测试，隔离 schema/staging 验证仍未完成。
