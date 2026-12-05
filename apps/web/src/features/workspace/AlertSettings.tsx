import "./styles.css";
import { useCallback, useEffect, useState } from "react";
import { configureTelegramAlerts, getTelegramAlertConfiguration } from "../../lib/api";
import PanelTitle from "../../shared/ui/PanelTitle";

function Runtime({ label, value, good }: { label: string; value: string; good?: boolean }) { return <div className="runtime-row"><span>{label}</span><span className={`state-chip ${good ? "good" : ""}`}><span className="mini-dot" />{value}</span></div>; }

function AlertSettings() {
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "error">("loading");
  const [configuration, setConfiguration] = useState<Awaited<ReturnType<typeof getTelegramAlertConfiguration>> | null>(null);
  const loadConfiguration = useCallback(async () => {
    setLoadState("loading");
    setLoadError("");
    try {
      setConfiguration(await getTelegramAlertConfiguration());
      setLoadState("loaded");
      return true;
    } catch (reason) {
      setLoadError(reason instanceof Error ? reason.message : "告警配置读取失败");
      setLoadState("error");
      return false;
    }
  }, []);
  useEffect(() => { void loadConfiguration(); }, [loadConfiguration]);
  const save = async () => {
    const value = chatId.trim();
    if (!value) { setError("请输入 Telegram 群组、频道用户名或数字 Chat ID"); return; }
    setBusy(true); setMessage(""); setError("");
    try {
      const result = await configureTelegramAlerts(value);
      if (!result.configured) throw new Error("服务端未确认告警目标已保存");
      setChatId("");
      setMessage("告警接收目标已保存。页面不会显示完整 Chat ID 或 Bot Token。");
      if (!(await loadConfiguration())) setMessage("告警接收目标已保存，但无法重新读取当前配置状态；请稍后重试查看。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "告警配置失败，请确认当前账号是 owner/admin");
    } finally { setBusy(false); }
  };
  const savedState = loadState === "loading" ? "读取中…" : loadState === "error" ? "状态未知" : configuration?.configured ? `已配置 · ${configuration.destinations.length} 个活动目标` : "尚未配置";
  return <>
    <section className="action-panel panel">
      <div><div className="panel-kicker">TELEGRAM OPERATIONS ALERTS</div><h2>配置 Telegram 告警</h2><p>输入一个接收运维告警的群组或频道 Chat ID。私有群通常是 -100 开头的数字；公开频道可填写 @username。保存会添加或重新启用此目标，不会自动移除其他已保存目标。</p></div>
      <form className="form-grid alert-settings-form" onSubmit={(event) => { event.preventDefault(); if (!busy && loadState !== "loading" && chatId.trim()) void save(); }}>
        <label className="form-field"><span>告警接收目标 *</span><input value={chatId} onChange={(event) => setChatId(event.target.value)} placeholder="例如 -1001234567890 或 @my_alerts" autoCapitalize="none" autoCorrect="off" /></label>
        <button type="submit" className="primary-button" disabled={busy || loadState === "loading" || !chatId.trim()}>{busy ? "保存中…" : loadState === "loading" ? "正在读取配置…" : "保存告警目标"}</button>
      </form>
      {message && <div className="form-message" role="status" aria-live="polite">{message}</div>}
      {error && <div className="error-banner" role="alert">{error}</div>}
    </section>
    <section className="panel table-panel">
      <PanelTitle title="配置状态" kicker="SERVER-SAVED SETTINGS" />
      {loadState === "loading" && <div className="form-message" role="status" aria-live="polite">正在读取当前工作空间的告警配置…</div>}
      {loadState === "error" && <div className="error-banner" role="alert">无法读取当前工作空间的告警配置：{loadError} <button type="button" className="secondary-button small" onClick={() => void loadConfiguration()}>重试</button></div>}
      <div className="runtime-list">
        <Runtime label="服务端保存状态" value={savedState} good={loadState === "loaded" && Boolean(configuration?.configured)} />
        {loadState === "loaded" && configuration?.destinations.map((destination, index) => <Runtime key={`${destination.maskedDestination}-${destination.updatedAt}-${index}`} label={`已保存目标 ${index + 1}（脱敏）`} value={`${destination.maskedDestination} · 更新于 ${new Date(destination.updatedAt).toLocaleString("zh-CN")}`} good />)}
        {loadState === "loaded" && !configuration?.configured && <Runtime label="已保存目标" value="暂无" />}
        <Runtime label="本地草稿" value={chatId.trim() ? "待保存" : "无待保存草稿"} good={!chatId.trim()} />
        <Runtime label="Bot 身份" value="@TGAdOpsBot" good />
        <Runtime label="Bot 权限" value="需允许发送消息" />
        <Runtime label="Token 安全" value="不会暴露到前端" good />
      </div>
      <p className="form-message">此处仅列出当前工作空间独立保存的目标；接收目标仅显示脱敏值。平台级默认渠道（若存在）不在此列示。请先把 Bot 加入目标群/频道并授予发送消息权限。</p>
    </section>
  </>;
}

export default AlertSettings;
