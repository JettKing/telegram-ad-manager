# Production Schema Adapter

`apps/api/src/production-*.ts` 针对 Cloudflare D1 真实生产 schema 提供独立适配器，不使用仓库旧的开发 `ad_*` 发布表契约。发布适配器使用 `publish_tasks` 的 `available_at`、`locked_at`、`completed_at` 和 `telegram_message_ids_json` 字段，使用 `publish_task_logs` 记录 attempt，使用 `ad_schedules.start_at/end_at/timezone/repeat_until`，并从订单和 `creative_media` 生成 Telegram 发布 payload。

生产频道发布权限通过 `telegram_channel_permissions.can_post_messages` 查询。成功发布会保存 Telegram message IDs、更新任务为 succeeded 和订单为 published；重试使用 `available_at` 与 `max_attempts`，最终失败进入 dead-letter 或 uncertain。到期处理逐个删除保存的 message IDs，成功后订单为 completed。

当前 Worker 在 `D1_SCHEMA_CONTRACT=production-0026` 下选择生产适配器；未设置时保留本地旧适配器，避免开发数据库契约被静默切换。生产历史迁移保存在 `apps/api/production-migrations/archive/`，Wrangler 只扫描 `apps/api/production-migrations/active/`。当前 active chain 为 `0018`–`0026`，其中 0026 提供 USDT/TRC20 checkout 字段、交易事件和扫描状态表。

生产部署 workflow 会在迁移前导出并验证 D1 备份，然后应用 active migrations、部署 Worker、配置 secrets 和执行 Bot 校验。当前部署提交为 `c884430`，workflow run 为 `46598753759`。代码/CI、部署成功和真实 Telegram/财务 E2E 仍分别记录；真实客户通知、真实流水对账和小额链上付款验收见 `docs/production-acceptance-2026-12-01.md`。
