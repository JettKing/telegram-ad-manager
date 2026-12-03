import { execFileSync } from "node:child_process";

const DATABASE = "tg-ad-manager";
const CONFIG = "wrangler.production.jsonc";

const candidateWhere = `
  cm.tenant_id = o.tenant_id
  AND cm.workspace_id = o.workspace_id
  AND cm.created_at = o.created_at
  AND cm.creative_id = o.creative_id
  AND cm.bot_identity_id IS NULL
  AND cm.telegram_message_id IS NULL
  AND cm.source_chat_id IS NULL
  AND cm.review_status = 'approved'
  AND json_valid(COALESCE(o.media_items_json, '[]')) = 1
  AND EXISTS (
    SELECT 1
    FROM json_each(o.media_items_json) AS item
    WHERE json_extract(item.value, '$.fileId') = cm.file_id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM payment_submissions p
    WHERE p.proof_file_ref = cm.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM media_group_items gi
    WHERE gi.media_asset_id = cm.id
  )`;

const previewSql = `
SELECT
  cm.id AS media_id,
  o.id AS order_id,
  o.order_no,
  cm.file_id,
  cm.media_type,
  cm.created_at
FROM creative_media cm
JOIN ad_orders o ON o.creative_id = cm.creative_id
WHERE ${candidateWhere}
ORDER BY cm.created_at ASC, cm.id ASC`;

const deleteSql = `
DELETE FROM creative_media
WHERE id IN (
  SELECT cm.id
  FROM creative_media cm
  JOIN ad_orders o ON o.creative_id = cm.creative_id
  WHERE ${candidateWhere}
)`;

interface Options {
  apply: boolean;
  confirm: boolean;
  local: boolean;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    apply: argv.includes("--apply"),
    confirm: argv.includes("--confirm"),
    local: argv.includes("--local"),
  };
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(`用法：
  pnpm tsx scripts/cleanup-duplicate-order-media.ts                 # 生产库预览
  pnpm tsx scripts/cleanup-duplicate-order-media.ts --local         # 本地 D1 预览
  pnpm tsx scripts/cleanup-duplicate-order-media.ts --apply --confirm # 执行生产库删除

默认只预览，不会修改数据库。--apply 必须同时搭配 --confirm。`);
    process.exit(0);
  }
  if (options.apply && !options.confirm) {
    throw new Error("执行删除必须同时传入 --apply --confirm；否则脚本只允许预览");
  }
  return options;
}

function executeD1(sql: string, local: boolean): unknown {
  const args = [
    "wrangler",
    "d1",
    "execute",
    DATABASE,
    local ? "--local" : "--remote",
    "--config",
    CONFIG,
    "--command",
    sql,
    "--json",
  ];
  const output = execFileSync("pnpm", ["exec", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 10 * 1024 * 1024,
  });
  try {
    return JSON.parse(output);
  } catch {
    return output.trim();
  }
}

function printResult(result: unknown): void {
  if (typeof result === "string") {
    console.log(result);
    return;
  }
  console.log(JSON.stringify(result, null, 2));
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const target = options.local ? "本地 D1" : "远程生产 D1";
  console.log(`目标数据库：${target}`);
  console.log("候选判定：订单创建时间一致、订单专属 creative、无 Telegram 原始消息来源、文件 ID 出现在订单媒体列表，且未被付款凭证或媒体组引用。\n");

  const preview = executeD1(previewSql, options.local);
  console.log(options.apply ? "删除前候选记录：" : "只读预览结果：");
  printResult(preview);

  if (!options.apply) {
    console.log("\n未执行删除。确认候选记录无误后，使用 --apply --confirm 执行远程清理。\n");
    return;
  }

  console.log("\n开始删除候选重复素材记录……");
  const deleted = executeD1(deleteSql, options.local);
  console.log("删除结果：");
  printResult(deleted);
}

main();
