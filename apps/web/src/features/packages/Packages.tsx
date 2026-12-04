import "./styles.css";
import { useState } from "react";
import type { Package } from "../../lib/api";
import { createPackage, setPackageEnabled, updatePackage } from "../../lib/api";
import { useConfirmDialog } from "../../shared/feedback/ConfirmDialog";
import Empty from "../../shared/feedback/EmptyState";
import ResourceLoadFeedback from "../../shared/feedback/ResourceLoadFeedback";
import PanelTitle from "../../shared/ui/PanelTitle";
import { ASSETS, assetScale, formatMoney, parseAtomicAmount } from "../../lib/money";

type SetupLoadStatus = "loading" | "loaded" | "error";
const money = (minor: number, currency = "CNY", scale = 2, network?: string | null) => formatMoney(minor, currency, scale, network);
const isRetiredPackage = (item: Package) => item.currency === "TON" || (item.currency === "USDT" && item.network === "TON");
function minorToInput(minor: number, scale: number): string { const atomic = BigInt(Math.trunc(minor)); const divisor = 10n ** BigInt(scale); const whole = atomic / divisor; const fraction = scale ? (atomic % divisor).toString().padStart(scale, "0").replace(/0+$/, "") : ""; return fraction ? `${whole}.${fraction}` : whole.toString(); }

export default function Packages({ packages, loadState, loadError, onRefresh }: { packages: Package[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<Package | null>(null);
  const [name, setName] = useState(""); const [adType, setAdType] = useState("text"); const [price, setPrice] = useState(""); const [currency, setCurrency] = useState("CNY"); const [network, setNetwork] = useState("TRON"); const [publishCount, setPublishCount] = useState("1");
  const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirmDialog();
  const scale = assetScale(currency, editing?.currency === currency ? editing.currency_scale : undefined); const networks = ASSETS.find((asset) => asset.code === currency)?.networks ?? [];
  const legacyUsdtNetwork = editing?.currency === "USDT" && editing.network === "TON" && currency === "USDT";
  const retiredSelection = currency === "TON" || Boolean(legacyUsdtNetwork && network === "TON");
  const showNetworkSelect = networks.length > 1 || legacyUsdtNetwork;
  const reset = () => { setEditing(null); setName(""); setAdType("text"); setPrice(""); setCurrency("CNY"); setNetwork("TRON"); setPublishCount("1"); };
  const beginEdit = (item: Package) => { setEditing(item); setName(item.name); setAdType(item.ad_type); setCurrency(item.currency); setNetwork(item.network || "TRON"); setPrice(minorToInput(item.price_minor, item.currency_scale)); setPublishCount(String(item.publish_count || 1)); setMessage(""); setError(""); };
  const submit = async () => {
    setBusy(true); setMessage(""); setError("");
    try {
      const input = { name: name.trim(), adType, description: editing?.description, priceMinor: parseAtomicAmount(price, scale), currency, network: networks.length ? network : undefined, publishCount: Number(publishCount), displayDurationSeconds: editing?.display_duration_seconds ?? undefined, pinDurationSeconds: editing?.pin_duration_seconds ?? undefined, publishIntervalSeconds: editing?.publish_interval_seconds ?? undefined, autoUnpin: editing?.auto_unpin === 1, attemptAutoDelete: editing?.attempt_auto_delete === 1, deleteFailurePolicy: editing?.delete_failure_policy ?? "manual", discountPriceMinor: editing?.discount_price_minor ?? undefined, isPublic: editing ? Boolean(editing.is_public) : true };
      if (editing) { await updatePackage(editing.id, input); setMessage("套餐资料已更新；已创建订单的价格快照不变"); }
      else { await createPackage(input); setMessage("套餐已创建"); }
      reset(); await onRefresh();
    } catch (e) { setError(e instanceof Error ? e.message : editing ? "更新套餐失败" : "创建套餐失败"); }
    finally { setBusy(false); }
  };
  const toggleEnabled = async (item: Package) => {
    const enabled = item.is_enabled !== 1;
    if (enabled && isRetiredPackage(item)) return;
    if (!enabled && !(await confirm({ title: "确认停售套餐", description: "停售后不能用于新订单；已创建订单的价格与排期不受影响。", confirmLabel: "确认停售" }))) return;
    setBusy(true); setError(""); setMessage("");
    try { await setPackageEnabled(item.id, enabled); setMessage(enabled ? "套餐已恢复在售" : "套餐已停售；历史订单不受影响"); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "套餐状态更新失败"); }
    finally { setBusy(false); }
  };
  return <>
    <section className="action-panel panel">
      <div><div className="panel-kicker">PACKAGE CATALOG</div><h2>{editing ? `编辑套餐：${editing.name}` : "创建广告套餐"}</h2><p>改价只影响新订单；已创建订单沿用当时的价格、币种和网络快照。停售仅阻止新订单。</p></div>
      <div className="form-grid">
        <label className="form-field"><span>套餐名称 *</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="form-field"><span>广告类型 *</span><input value={adType} onChange={(e) => setAdType(e.target.value)} /></label>
        <label className="form-field"><span>币种 / 资产 *</span><select value={currency} onChange={(e) => { setCurrency(e.target.value); setPrice(""); const next = ASSETS.find((asset) => asset.code === e.target.value); setNetwork(next?.networks[0] ?? "TRON"); }}>{editing?.currency === "TON" && <option value="TON" disabled>TON（历史套餐）</option>}{ASSETS.map((asset) => <option key={asset.code} value={asset.code}>{asset.label}</option>)}</select></label>
        {showNetworkSelect ? <label className="form-field"><span>区块链网络 *</span><select value={network} onChange={(e) => setNetwork(e.target.value)}>{legacyUsdtNetwork && <option value="TON" disabled>TON（历史网络）</option>}{networks.map((value) => <option key={value} value={value}>{value}</option>)}</select></label> : networks.length === 1 ? <div className="form-field"><span>区块链网络</span><div className="form-message">{networks[0]}</div></div> : null}
        <label className="form-field"><span>套餐价格（{currency}，最多 {scale} 位小数）*</span><input type="text" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <label className="form-field"><span>发布次数 *</span><input type="number" min="1" step="1" value={publishCount} onChange={(e) => setPublishCount(e.target.value)} /></label>
        <div className="button-row"><button type="button" className="primary-button" onClick={() => void submit()} disabled={busy || retiredSelection || !name.trim() || !price.trim()}>{busy ? "保存中…" : editing ? "保存修改" : "创建套餐"}</button>{editing && <button type="button" className="secondary-button" onClick={reset} disabled={busy}>取消编辑</button>}</div>
      </div>
      {editing?.currency === "TON" && currency === "TON" && <div className="form-message" role="status">旧 TON 币种套餐仅保留历史记录，不能再用于新订单。可改选 CNY、USD 或 USDT 并重新填写价格后保存。</div>}
      {legacyUsdtNetwork && network === "TON" && <div className="form-message" role="status">旧 USDT-TON 套餐仅保留历史记录，不能用于新订单。选择 TRON 并确认价格后，可将其迁移为 USDT-TRON 套餐。</div>}
      {message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section className="panel table-panel"><PanelTitle title="广告套餐" kicker={`${packages.length} PACKAGES`} /><ResourceLoadFeedback label="套餐" loadState={loadState} loadError={loadError} hasData={packages.length > 0} onRefresh={onRefresh} />{packages.length ? <div className="package-grid">{packages.map((item) => <article className="package-card" key={item.id}><div className="package-top"><span className="package-type">{item.ad_type}</span><span className={`state-chip ${isRetiredPackage(item) ? "" : item.is_enabled ? "good" : ""}`}>{isRetiredPackage(item) ? item.currency === "TON" ? "币种已停用" : "TON 网络已停用" : item.is_enabled ? "在售" : "已停售"}</span></div><h3>{item.name}</h3><p>{item.description || "未填写套餐说明"}</p><strong>{money(item.price_minor, item.currency, item.currency_scale, item.network)}</strong><small>{item.publish_count} 次发布 · {item.is_public ? "公开" : "私有"}</small><div className="button-row package-actions"><button type="button" className="secondary-button small" onClick={() => beginEdit(item)} disabled={busy}>编辑</button><button type="button" className="secondary-button small" onClick={() => void toggleEnabled(item)} disabled={busy || (isRetiredPackage(item) && item.is_enabled !== 1)}>{isRetiredPackage(item) ? item.is_enabled ? "停用旧套餐" : "旧选项已停用" : item.is_enabled ? "停售" : "恢复在售"}</button></div></article>)}</div> : loadState === "loaded" ? <Empty title="暂无广告套餐" text="创建第一个可售套餐后即可创建订单。" /> : null}</section>{dialog}
  </>;
}
