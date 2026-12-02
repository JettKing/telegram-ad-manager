# PROJECT_STATUS

状态核对日期：2026-12-03（Asia/Shanghai）

## 总体判断

项目已完成核心运营代码、生产迁移、前后端部署和 USDT/TRC20 自动收款部署。当前生产 contract 为 `production-0026`，后端部署提交为 `9c32404`，部署 workflow `46976928838` 成功。

首发生产范围包括 Telegram Bot、Mini App、Web 管理后台、频道绑定、客户/套餐/订单、付款审核、财务流水、排期发布、到期处理、订阅 checkout 和 USDT/TRC20 自动收款。操作者已确认 Bot `/start`、Mini App 打开、测试频道绑定、测试频道发布和到期删除。

完整业务/财务 E2E 仍需要真实测试账号、真实客户会话和资产所有者执行的小额链上付款。部署成功、自动化测试和健康检查不等于真实资金已经到账，也不等于客户通知已经送达。

## 当前验证

- 当前仓库：`main`，最新提交 `47bd085`（文档同步）；生产代码提交为 `9c32404`。
- 后端部署：`46976928838` 成功；CI：`46976928904` 成功。
- 生产 D1：active migrations `0018`–`0026` 已应用；0026 启用 USDT/TRC20 checkout 字段、交易事件和扫描状态表。
- 本地门禁：`cf:config:check`、`db:check`、`db:baseline:check`、typecheck、lint、test、build、`git diff --check` 均通过。
- Vitest：27 个测试文件、177 项通过、0 项失败；SQLite 财务、成员邀请和订阅 API fixture 通过。
- Schema baseline：135 个应用对象、74 个索引、外键检查为空；inventory 已同步 0026 对象。
- 线上 `/health`、`/health/ready`、Cron liveness、Pages 首页和未授权访问边界均已核验通过。
- TRONSCAN transfer API 只读查询成功；TRON 收款地址已通过主网 Base58Check 校验。

## 当前代码覆盖

- 身份与权限：Telegram Mini App 登录、session、租户/Workspace 上下文和 RBAC。
- 核心运营：频道绑定、客户 CRM、套餐、订单、付款凭证、付款审核、财务对账、排期和发布运维。
- 媒体：Telegram 媒体接入、审核、替换、订单素材选择和发布前预览代码路径。
- 成员与审计：成员查询、角色更新、暂停/恢复、邀请、审计日志和平台管理员管理。
- 客户通知：outbox/Cron 实现已部署，但真实客户会话送达仍需验收。
- 订阅：FREE/PRO/BUSINESS 计划、checkout、人工审核、SaaS 账本，以及 USDT/TRC20 唯一金额、官方合约校验、20 确认和幂等自动激活。
- 退款：退款审批与实际出款分离，记录实际出款操作者、方式、时间和流水号；迁移前历史记录仍需人工核对。

## 尚未完成的外部验收

1. 真实 Telegram Mini App 登录后的媒体入库、审核、相册和订单素材选择。
2. 客户 → 套餐 → 订单 → 内容/媒体 → 付款凭证 → 审核 → 排期 → 发布 → 到期删除的完整业务闭环。
3. CNY、USD、TON、USDT 人工收退款的真实银行/支付渠道流水对账。
4. 真实小额 USDT/TRC20 付款达到 20 个确认后的自动激活、订阅事件和 SaaS 账本验证。
5. 客户通知真实送达，以及通知/发布失败恢复。
6. 历史退款如重新出现，必须逐笔用银行/支付渠道流水核验；不得直接清除 `disbursement_legacy_inferred`。

## 文档事实源

- 当前验收记录：`docs/production-acceptance-2026-12-01.md`
- 当前部署说明：`DEPLOYMENT.md`
- 当前 API 说明：`API_SPEC.md`
- 当前测试报告：`TEST_REPORT.md`
- 历史审计和开发日志保留原始时间点，统一以各文件的日期和本文件为当前状态解释。
