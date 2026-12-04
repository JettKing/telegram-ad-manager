import "./styles.css";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Customer } from "../../lib/api";
import { createCustomer, setCustomerStatus, updateCustomer } from "../../lib/api";
import { useConfirmDialog } from "../../shared/feedback/ConfirmDialog";
import Empty from "../../shared/feedback/EmptyState";
import ResourceLoadFeedback from "../../shared/feedback/ResourceLoadFeedback";
import PanelTitle from "../../shared/ui/PanelTitle";
import StatusBadge from "../../shared/ui/StatusChip";
import TableField from "../../shared/ui/TableField";
import { formatMoney } from "../../lib/money";

type SetupLoadStatus = "loading" | "loaded" | "error";
const money = (minor: number) => formatMoney(minor);

function Customers({ customers, loadState, loadError, onRefresh }: { customers: Customer[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState(""); const [contact, setContact] = useState(""); const [telegramUserId, setTelegramUserId] = useState(""); const [telegramUsername, setTelegramUsername] = useState(""); const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  const { confirm, dialog } = useConfirmDialog();
  const customerFormRef = useRef<HTMLFormElement>(null);
  const customerNameInputRef = useRef<HTMLInputElement>(null);
  const [editFocusRequest, setEditFocusRequest] = useState(0);
  const reset = () => { setEditing(null); setName(""); setContact(""); setTelegramUserId(""); setTelegramUsername(""); setNotes(""); setMessage(""); setError(""); };
  const beginEdit = (customer: Customer) => { setEditing(customer); setName(customer.name); setContact(customer.contact ?? ""); setTelegramUserId(customer.telegram_user_id ?? ""); setTelegramUsername(customer.telegram_username ?? ""); setNotes(customer.notes ?? ""); setError(""); setMessage(""); setEditFocusRequest((request) => request + 1); };
  useEffect(() => {
    if (!editFocusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      customerFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      customerNameInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editFocusRequest]);
  const submit = async () => {
    if (!name.trim()) { setError("请填写客户名称"); return; }
    setBusy(true); setError(""); setMessage("");
    const input = { name: name.trim(), contact: contact.trim() || undefined, telegramUserId: telegramUserId.trim() || undefined, telegramUsername: telegramUsername.trim() || undefined, source: editing?.source ?? "manual", notes: notes.trim() || undefined, status: editing?.status ?? "normal" };
    try {
      const successMessage = editing ? "客户资料已更新；历史订单快照不变" : "客户已创建";
      if (editing) await updateCustomer(editing.id, input);
      else await createCustomer({ ...input, status: undefined });
      reset(); setMessage(successMessage); await onRefresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : editing ? "客户更新失败" : "客户新增失败"); }
    finally { setBusy(false); }
  };
  const toggleStatus = async (customer: Customer) => {
    const status = customer.status === "inactive" ? "normal" : "inactive";
    if (status === "inactive" && !(await confirm({ title: "确认停用客户", description: "停用后该客户不能创建新订单；历史订单、付款和退款记录会保留。", confirmLabel: "确认停用" }))) return;
    setBusy(true); setError(""); setMessage("");
    try { await setCustomerStatus(customer.id, status); setMessage(status === "inactive" ? "客户已停用；历史记录保留" : "客户已恢复，可用于新订单"); await onRefresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "客户状态更新失败"); }
    finally { setBusy(false); }
  };
  return <><section className="action-panel panel customer-form-panel"><form ref={customerFormRef} className="customer-form-panel" onSubmit={(event) => { event.preventDefault(); if (!busy) void submit(); }}><div className="customer-form-heading"><div><div className="panel-kicker">CRM</div><h2>{editing ? `编辑客户：${editing.name}` : "新增客户"}</h2><p>填写 Telegram 用户 ID 或用户名后，系统才能向客户发送订单状态通知；停用仅阻止新订单，历史记录保留。</p></div><div className="button-row customer-form-actions"><button type="submit" className="primary-button" disabled={busy}>{busy ? "保存中…" : editing ? "保存修改" : "保存客户"}</button>{editing && <button type="button" className="secondary-button" onClick={reset} disabled={busy}>取消编辑</button>}</div></div><div className="form-grid customer-form-grid"><label className="form-field"><span>客户名称 *</span><input ref={customerNameInputRef} value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" /></label><label className="form-field"><span>联系方式</span><input value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="tel" /></label><label className="form-field"><span>Telegram 用户 ID</span><input value={telegramUserId} onChange={(e) => setTelegramUserId(e.target.value)} inputMode="numeric" /></label><label className="form-field"><span>Telegram 用户名</span><input value={telegramUsername} onChange={(e) => setTelegramUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" /></label><label className="form-field"><span>客户备注</span><input value={notes} onChange={(e) => setNotes(e.target.value)} /></label></div>{message && <div className="form-message" role="status">{message}</div>}{error && <div className="error-banner" role="alert">{error}</div>}</form></section><section className="panel table-panel"><PanelTitle title="客户列表" kicker={`${customers.length} CUSTOMERS`} /><ResourceLoadFeedback label="客户" loadState={loadState} loadError={loadError} hasData={customers.length > 0} onRefresh={onRefresh} />{customers.length ? <CustomerTable customers={customers} busy={busy} onEdit={beginEdit} onToggleStatus={(customer) => void toggleStatus(customer)} /> : loadState === "loaded" ? <Empty title="暂无客户" text="先新增一个客户，再创建订单。" /> : null}</section>{dialog}</>;
}

function CustomerTable({ customers, busy, onEdit, onToggleStatus }: { customers: Customer[]; busy: boolean; onEdit: (customer: Customer) => void; onToggleStatus: (customer: Customer) => void }) {
  return <>
    <div className="customer-card-list" role="list" aria-label="客户简要信息">
      {customers.map((customer) => <details className="customer-card" role="listitem" key={customer.id}>
        <summary className="customer-card-summary">
          <span className="customer-card-summary-main"><strong>{customer.name}</strong></span>
          <span className="customer-card-summary-spend"><span>累计消费 </span>{money(customer.total_spend_minor)}</span>
          <span className="customer-card-summary-status"><StatusBadge status={customer.status} /></span>
          <ChevronRight className="customer-card-chevron" size={15} aria-hidden="true" />
        </summary>
        <div className="customer-card-details">
          <div className="customer-card-facts">
            <div className="customer-card-fact"><span>Telegram 用户名</span><strong>{customer.telegram_username ? `@${customer.telegram_username.replace(/^@/, "")}` : "未填写"}</strong></div>
            <div className="customer-card-fact"><span>Telegram 用户 ID</span><strong>{customer.telegram_user_id || "未填写"}</strong></div>
            <div className="customer-card-fact customer-card-fact-contact"><span>联系方式</span><strong>{customer.contact || "未填写"}</strong></div>
          </div>
          <div className="button-row customer-card-actions">
            <button className="secondary-button small" onClick={() => onEdit(customer)} disabled={busy}>编辑</button>
            <button className="secondary-button small" onClick={() => onToggleStatus(customer)} disabled={busy}>{customer.status === "inactive" ? "恢复" : "停用"}</button>
          </div>
        </div>
      </details>)}
    </div>
    <div className="data-table customer-table customer-table-desktop" role="table" aria-label="客户列表"><div className="table-head" role="row">{["客户", "Telegram 身份", "联系方式", "状态", "累计消费", "操作"].map((label) => <span role="columnheader" key={label}>{label}</span>)}</div>{customers.map((customer) => <div className="table-row customer-row" role="row" key={customer.id}><TableField label="客户" className="table-row-title customer-card-name"><strong>{customer.name}</strong></TableField><TableField label="Telegram 身份" className="customer-card-telegram"><div className="customer-telegram-identity"><span><small>用户名</small><strong>{customer.telegram_username ? `@${customer.telegram_username.replace(/^@/, "")}` : "未填写"}</strong></span><span><small>用户 ID</small><strong>{customer.telegram_user_id || "未填写"}</strong></span></div></TableField><TableField label="联系方式" className="customer-card-contact">{customer.contact || "—"}</TableField><TableField label="状态" className="customer-card-status"><StatusBadge status={customer.status} /></TableField><TableField label="累计消费" className="customer-card-spend">{money(customer.total_spend_minor)}</TableField><TableField label="操作" className="table-actions customer-card-actions"><div className="button-row"><button className="secondary-button small" onClick={() => onEdit(customer)} disabled={busy}>编辑</button><button className="secondary-button small" onClick={() => onToggleStatus(customer)} disabled={busy}>{customer.status === "inactive" ? "恢复" : "停用"}</button></div></TableField></div>)}</div>
  </>;
}

export default Customers;
