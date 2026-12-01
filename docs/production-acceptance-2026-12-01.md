# TG Ad Manager V1.1 生产业务验收记录

验收日期：2026-12-01（Asia/Shanghai）  
验收提交：`c884430`  
生产后端部署：GitHub Actions `deploy-backend` run `46598753759`  
生产前端：`https://telegram-ad-manager.pages.dev`  
生产 API：`https://tg-ad-manager-api.huaaplus.workers.dev`

## 结论

首发运营范围已正式部署并通过自动化发布门禁、生产健康检查和生产配置检查。当前可以对外运行 Telegram 广告运营后台、订单/付款审核、排期发布、通知基础设施及 USDT/TRC20 订阅收款代码。

“完整业务验收”仍不能仅凭 CI、健康检查或代码测试宣称全部完成。以下需要真实 Telegram 用户、测试频道、测试客户会话和小额链上付款才能形成外部行为证据；本次没有代用户转账，也没有伪造这些结果。

## 已通过的自动化验收

- 生产部署 workflow 成功：备份生产 D1、备份校验、生产迁移、Worker 部署、Worker secret 配置、Bot identity 校验和 Bot 命令菜单注册均成功。
- 生产 active migrations 已包含 `0026_saas_crypto_usdt_tron.sql`。
- `pnpm cf:config:check` 通过。
- `pnpm db:check` 通过，生产迁移链连续到 0026。
- `pnpm db:baseline:check` 通过：135 个应用对象、74 个索引、`foreign_key_check` 为空；已将 0026 的 USDT/TRC20 表和索引纳入 `docs/production-schema-inventory.json`。
- `pnpm typecheck`、`pnpm lint`、`pnpm build` 通过。
- Vitest：26 个测试文件、165 个测试通过，0 个失败。
- SQLite 生产财务、成员邀请、订阅 API 集成回归通过。
- 线上 `/health` 返回依赖 configured；`/health/ready` 返回 HTTP 200、`ready: true`、`blocking: []`。
- 线上 Cron liveness 返回 healthy，未发现 stale snapshot。
- 未登录访问受保护订阅 API 返回 HTTP 401，认证边界正常。
- Pages 首页返回 HTTP 200。
- TRONSCAN transfer API 使用已配置的 API Key 只读查询成功。
- TRON 收款地址通过 TRON 主网 Base58Check 校验。

## 已有外部验收记录

项目既有记录中，操作者已确认以下生产动作通过：

- Bot `/start` 回复。
- Telegram Mini App 打开。
- 测试频道绑定。
- 生产后台向测试频道发送消息。
- 广告到期删除。

## 仍需真实业务动作确认

### Telegram 和媒体

使用真实测试 Telegram 账号在 Mini App 中登录，上传单媒体和相册媒体，验证媒体入库、幂等去重、审核通过/拒绝、订单素材选择、预览和发布前状态。

### 广告订单闭环

在真实测试 Workspace 中完成：客户创建 → 套餐选择 → 订单创建 → 内容/媒体编辑 → 提交订单 → 上传付款凭证 → 管理员审核 → 排期 → 发布 → 到期删除。需要核对订单金额快照、租户隔离、权限拒绝、失败重试和审计记录。

### 多币种人工财务

分别以 CNY、USD、TON、USDT 测试人工收款、付款审核、账本入账、退款申请、退款审批和对账。USDT 还需覆盖 TON/TRON 网络字段约束、错误金额、重复交易和人工处理路径。不得用健康检查或本地 SQLite 结果替代真实财务流水核对。

### USDT/TRC20 自动收款

创建一个真实测试订阅 checkout，确认前端显示收款地址、唯一 USDT 金额和 TRC20 网络；使用用户自己的测试钱包发送小额测试付款，等待至少 20 个确认，验证 Cron 扫描、交易哈希幂等、自动激活、订阅事件和 SaaS 财务流水。该步骤涉及真实资产，必须由资产所有者自行确认并执行。

### 客户通知和失败恢复

配置真实测试客户 Telegram 会话，验证订单状态、付款审核、发布成功/失败和到期处理通知送达；人为制造一次可恢复失败，验证 outbox 重试、告警、幂等和最终状态。

## 上线边界

本次上线不保存钱包私钥或助记词，不执行自动转账，不实现自动续费，不接入 Cryptomus。错误合约、错误网络、少付、多付、重复、过期或金额歧义的链上交易不会自动开通订阅，会进入事件记录并等待人工处理。

## 相关证据

- 部署 workflow：https://github.com/JettKing/telegram-ad-manager/actions/runs/46598753759
- 本地生产 schema inventory：`docs/production-schema-inventory.json`
- USDT/TRC20 迁移：`apps/api/production-migrations/active/0026_saas_crypto_usdt_tron.sql`
- 扫描器：`apps/api/src/crypto-usdt.ts`
