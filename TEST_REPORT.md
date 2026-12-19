# TEST_REPORT

## 当前发布门禁（2026-12-03）

当前生产发布提交：`9c32404`。后端部署 workflow `46976928838` 和 CI run `46976928904` 均成功。

以下检查已通过：

- `pnpm cf:config:check`
- `pnpm db:check`
- `pnpm db:baseline:check`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`
- `pnpm build`
- `git diff --check`

Vitest 当前结果为 27 个测试文件、177 项通过、0 项失败。SQLite 生产财务、成员邀请和订阅 API 集成 fixture 也通过。生产 baseline check 已包含 0026 的 USDT/TRC20 表和索引，外键检查为空。

## 线上 smoke test

部署后已验证：

- Worker `/health` 返回依赖 configured。
- `/health/ready` 返回 HTTP 200、`ready: true`、`blocking: []`。
- `/api/v1/operations/cron-liveness` 返回 healthy 且未 stale；接口使用 25 分钟心跳宽限期以容忍 GitHub Actions 调度延迟，并在响应中区分 `cron_degraded`、`cron_down`、`snapshot_stale` 和 `snapshot_missing`。GitHub 监控工作流会重试瞬时网络错误并打印完整响应，只有 HTTP 503 才会失败。
- 未登录访问受保护订阅 API 返回 HTTP 401。
- Pages 首页返回 HTTP 200。
- TRONSCAN transfer API 使用配置 Key 的只读查询成功。

## 外部业务边界

操作者此前已确认 Bot `/start`、Mini App 打开、测试频道绑定、测试频道发布和到期删除。以上不等同于完整业务 E2E。

尚未由本次自动化证据证明的项目包括：真实 Telegram 登录后的媒体入库/审核、完整订单到付款审核、CNY/USD/TON/USDT 真实流水对账、客户通知送达、失败恢复，以及真实小额 USDT/TRC20 付款达到 20 确认后的自动激活。真实资金动作必须由资产所有者自行执行。

## 历史记录

本文件下方的历史报告保留过去日期的测试数量和部署 run，不能覆盖本节当前状态。

### 2026-11-28 生产验收补充

操作者确认生产 Bot `/start`、Mini App、测试频道绑定、后台发送消息和到期删除通过；该记录不声称真实资金交易已执行。

### 2026-11-29 管理功能本地回归

客户、套餐、频道管理增强的本地回归通过；该记录属于当时提交，不代表当前线上部署或完整业务验收。
