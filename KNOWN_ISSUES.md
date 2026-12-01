# KNOWN_ISSUES

状态核对日期：2026-12-01（Asia/Shanghai）

## USDT/TRC20

USDT/TRC20 个人 TRON 地址自动收款已部署到生产 contract `production-0026`。生产迁移 0026 已应用，Worker 已配置收款地址和 TRONSCAN API Key，Cron 扫描路径已启用。

系统使用唯一金额、官方 TRON USDT/TRC20 合约校验、收款地址校验、交易哈希幂等和至少 20 个确认后自动激活订阅。转错金额、少付、多付、错误合约/网络、重复交易、过期付款和匹配歧义不会自动开通，会保留为事件记录并等待人工处理。

仍需使用真实测试钱包完成小额付款、20 确认、自动激活和 SaaS 账本的端到端验收。该验收涉及真实资产，必须由资产所有者自行执行。TON invoice 尚未实现；不保存私钥/助记词、不接 Cryptomus、不做自动续费。

## 其他未完成外部验收

- 媒体入库、审核、相册和订单素材选择的真实 Telegram E2E。
- 客户、套餐、订单、付款凭证、审核、排期、发布和到期处理的完整生产业务闭环。
- CNY、USD、TON、USDT 人工收款/退款的真实流水对账。
- 客户通知真实会话送达，以及通知/发布失败恢复。

## 历史文档说明

`PRODUCTION_READINESS_AUDIT.md`、`PRODUCTION_INTEGRATION.md`、`docs/PROJECT_AUDIT.md` 和 `docs/DEVELOPMENT_PROGRESS.md` 包含不同日期的审计快照。它们保留原始证据，不应覆盖当前入口文档和 [`docs/production-acceptance-2026-12-01.md`](docs/production-acceptance-2026-12-01.md) 中的最新状态。
