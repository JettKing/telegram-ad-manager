# 隔离 D1 写入回归 — 2026-12-01

## 结论

通过真实 Cloudflare D1 临时数据库完成订单、付款、退款、账本、排期、发布任务和租户隔离回归。临时库已删除，生产 D1 未写入。

## 临时资源

- 数据库：`tg-ad-manager-isolated-regression-20261201-0249`
- D1 ID：`584129e4-6f6a-4259-818f-11ad7cfb1bbf`
- 位置：ENAM
- 导入内容：baseline `0001_core_foundation.sql` + 归档 `0009`–`0017` + active `0018`–`0025`
- Cloudflare 导入：178 条语句，59 张表，439 行写入
- 删除结果：成功；按名称再次查询，`total_count=0`

## 回归结果

1. **订单创建/读取**：创建 `ord-reg`，CNY 100.00，应收金额、状态和支付状态读取正确。
2. **付款提交/审核/账本**：创建付款 `pay-reg`，审核为 approved，订单变为 `paid`，生成 payment credit 账本 10000 分。
3. **付款幂等**：使用相同 `idempotency_key` 重放，数据库 changes=0，没有重复付款记录。
4. **退款申请/批准/实际出款**：创建 `ref-reg`，批准后登记银行流水 `BANK-REF-REG-001`，实际出款金额 10000，订单变为 `refunded`。
5. **退款账本**：生成 refund debit 账本，账本总记录为 payment + refund 两条。
6. **退款幂等**：使用相同 `idempotency_key` 重放，数据库 changes=0，没有重复退款记录。
7. **排期创建/幂等**：创建 `sch-reg`，重复相同幂等键，数据库 changes=0。
8. **发布任务 claim**：`queued` 任务成功 claim 为 `processing`，attempts 从 0 变 1。
9. **发布任务单 owner**：同一任务第二次 claim changes=0，未发生双重 claim。
10. **发布失败恢复**：写入失败日志，任务回到 `queued`，保留 `SIMULATED_FAILURE` 错误码和 attempts=1。
11. **租户隔离读取**：其他租户读取 `ord-reg` 返回 0 行。
12. **租户隔离写入**：其他租户尝试修改 `ord-reg` changes=0，原订单内容未改变。
13. **外键检查**：Cloudflare D1 raw endpoint 的 `PRAGMA foreign_key_check` 返回空 rows。

## 数据计数

回归完成时临时库中：1 个订单、1 个付款、1 个退款、2 条财务账本、1 个排期、1 个发布任务。

## 限界

本次证明真实 Cloudflare D1 上的 schema、写入、幂等、租户范围、账本关联和排期/发布状态机基础可用；没有调用真实 Telegram API，也没有执行真实银行/链上转账，因此不替代真实 Telegram 媒体、客户通知和资金对账验收。
