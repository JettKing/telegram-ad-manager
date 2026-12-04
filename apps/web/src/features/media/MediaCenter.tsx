import "./styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, FileImage, X } from "lucide-react";
import type { MediaAsset } from "../../lib/api";
import { fetchMediaPreview, replaceMediaAsset, reviewMediaAsset } from "../../lib/api";
import Empty from "../../shared/feedback/EmptyState";
import ResourceLoadFeedback from "../../shared/feedback/ResourceLoadFeedback";

type SetupLoadStatus = "loading" | "loaded" | "error";

export default function MediaCenter({ assets, loadState, loadError, onRefresh }: { assets: MediaAsset[]; loadState: SetupLoadStatus; loadError: string; onRefresh: () => Promise<void> }) {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const isDrawerOpen = selected !== null;
  const [note, setNote] = useState("");
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const rejectNoteRef = useRef<HTMLTextAreaElement>(null);
  const detailDrawerRef = useRef<HTMLElement>(null);
  const detailReturnFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef<string | null>(busy);
  busyRef.current = busy;
  const closeDetails = useCallback((force = false) => {
    if (busyRef.current && !force) return;
    setSelected(null);
    setNote("");
    setReplacement("");
  }, []);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const originalBodyOverflow = document.body.style.overflow;
    const originalDocumentOverflow = document.documentElement.style.overflow;
    const returnFocusTarget = detailReturnFocusRef.current;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const drawer = detailDrawerRef.current;
      const initialFocus = drawer?.querySelector<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      (initialFocus ?? drawer)?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busyRef.current) closeDetails();
        return;
      }
      if (event.key !== "Tab" || !detailDrawerRef.current) return;
      const focusable = Array.from(detailDrawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((element) => element.offsetParent !== null);
      if (!focusable.length) { event.preventDefault(); detailDrawerRef.current.focus(); return; }
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !detailDrawerRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !detailDrawerRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalDocumentOverflow;
      if (returnFocusTarget?.isConnected) returnFocusTarget.focus();
    };
  }, [isDrawerOpen, closeDetails]);

  useEffect(() => {
    if (!selected) { setPreviewUrl(null); setPreviewMime(""); setPreviewError(""); return; }
    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null); setPreviewMime(""); setPreviewError(""); setPreviewLoading(true);
    void fetchMediaPreview(selected.id).then((blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (!active) { URL.revokeObjectURL(objectUrl); return; }
      setPreviewUrl(objectUrl); setPreviewMime(blob.type || selected.mime_type || "");
    }).catch((reason) => {
      if (active) setPreviewError(reason instanceof Error ? reason.message : "素材预览失败");
    }).finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [selected]);

  const statusLabel = (status: string) => status === "approved" ? "已通过" : status === "rejected" ? "已驳回" : "待审核";
  const typeLabel = (type: string) => type === "photo" ? "图片" : type === "video" ? "视频" : type === "document" ? "文件" : type;
  const pendingAssets = assets.filter((asset) => (asset.review_status || "pending") !== "approved");
  const visible = assets.filter((asset) => {
    const status = asset.review_status || "pending";
    const matchesTab = tab === "all" || status !== "approved";
    const haystack = `${asset.file_name || ""} ${asset.media_type} ${asset.caption || ""}`.toLowerCase();
    return matchesTab && (!query.trim() || haystack.includes(query.trim().toLowerCase()));
  });
  const alternatives = selected ? assets.filter((candidate) => candidate.id !== selected.id && candidate.media_type === selected.media_type) : [];

  const openDetails = (asset: MediaAsset, trigger: HTMLElement) => {
    detailReturnFocusRef.current = trigger;
    setSelected(asset);
    setNote("");
    setReplacement("");
    setError("");
  };
  const act = async (action: "approved" | "rejected" | "replace") => {
    if (!selected) return;
    if (action === "rejected" && !note.trim()) { setError("请先填写驳回原因"); return; }
    if (action === "replace" && !replacement) { setError("请先选择替换素材"); return; }
    setBusy(action); setMessage(""); setError("");
    try {
      if (action === "replace") {
        await replaceMediaAsset(selected.id, replacement);
        setMessage("素材已替换，并重新进入待审核状态");
        closeDetails(true);
        await onRefresh();
      } else {
        await reviewMediaAsset(selected.id, action, note.trim() || undefined);
        setMessage(action === "approved" ? "素材已审核通过" : "素材已驳回");
        closeDetails(true);
        await onRefresh();
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "素材操作失败"); }
    finally { setBusy(null); }
  };
  const keepRejectNoteVisible = () => {
    const scrollToNote = () => rejectNoteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    scrollToNote();
    window.setTimeout(scrollToNote, 280);
    window.setTimeout(scrollToNote, 560);
  };
  const formatMeta = (asset: MediaAsset) => [typeLabel(asset.media_type), asset.file_size ? `${Math.max(1, Math.round(asset.file_size / 1024))} KB` : "大小未知", asset.media_group_id ? "媒体组" : "单个素材"].join(" · ");
  const formatTime = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? "时间未知" : date.toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }); };

  return <>
    <section id="media-pending" className="panel table-panel media-inbox">
      <div className="media-inbox-heading">
        <div><div className="panel-kicker">MEDIA INBOX</div><h2>素材中心</h2><p>先处理待审核素材，点击卡片查看详情。</p></div>
        <div className="media-inbox-count"><strong>{pendingAssets.length}</strong><span>待处理</span></div>
      </div>
      <div className="media-inbox-toolbar">
        <div className="media-inbox-tabs" role="group" aria-label="素材筛选">
          <button type="button" aria-pressed={tab === "pending"} className={tab === "pending" ? "active" : ""} onClick={() => setTab("pending")}>待处理 <b>{pendingAssets.length}</b></button>
          <button type="button" aria-pressed={tab === "all"} className={tab === "all" ? "active" : ""} onClick={() => setTab("all")}>全部素材 <b>{assets.length}</b></button>
        </div>
        <label className="media-search"><span>搜索</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索文件名" aria-label="搜索素材文件名" /></label>
      </div>
      {message && <div className="form-message" role="status">{message}</div>}
      {error && !selected && <div className="error-banner" role="alert">{error}</div>}
      <ResourceLoadFeedback label="素材" loadState={loadState} loadError={loadError} hasData={assets.length > 0} onRefresh={onRefresh} />
      {visible.length ? <div className="media-inbox-list">{visible.map((asset) => {
        const status = asset.review_status || "pending";
        return <button type="button" className="media-inbox-card" key={asset.id} onClick={(event) => openDetails(asset, event.currentTarget)}>
          <span className={`media-inbox-icon ${asset.media_type}`} aria-hidden="true"><FileImage size={19} /></span>
          <span className="media-inbox-card-copy"><strong>{asset.file_name || `${typeLabel(asset.media_type)}素材`}</strong><span>{formatMeta(asset)}</span><small>{formatTime(asset.created_at)}</small></span>
          <span className={`media-inbox-status ${status}`}><i />{statusLabel(status)}<ChevronRight size={16} /></span>
        </button>;
      })}</div> : loadState === "loaded" ? <Empty title={tab === "pending" ? "没有待处理素材" : "暂无素材"} text={query ? "换一个文件名试试。" : "Webhook 收集到的图片、视频、文件和媒体组会出现在这里。"} /> : null}
    </section>
    {selected && <div className="media-detail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
      <aside ref={detailDrawerRef} className="media-detail-drawer" role="dialog" aria-modal="true" aria-labelledby="media-detail-title" tabIndex={-1}>
        <header className="media-detail-header"><div><div className="panel-kicker">MEDIA DETAIL</div><h2 id="media-detail-title">素材详情</h2></div><button type="button" className="icon-button" onClick={() => closeDetails()} aria-label="关闭素材详情"><X size={18} /></button></header>
        <div className="media-detail-body">
          <div className="media-detail-preview">{previewLoading && <span>正在加载预览…</span>}{previewError && <><FileImage size={30} /><span>{previewError}</span></>}{!previewLoading && !previewError && previewUrl && ((selected.media_type === "photo") || previewMime.startsWith("image/")) && <img src={previewUrl} alt={selected.file_name || "素材预览"} />}{!previewLoading && !previewError && previewUrl && ((selected.media_type === "video") || previewMime.startsWith("video/")) && <video src={previewUrl} controls playsInline preload="metadata" />}{!previewLoading && !previewError && previewUrl && selected.media_type !== "photo" && selected.media_type !== "video" && !previewMime.startsWith("image/") && !previewMime.startsWith("video/") && (previewMime === "application/pdf" ? <iframe src={previewUrl} title={selected.file_name || "文件预览"} /> : <><FileImage size={30} /><span>此文件类型暂不支持内嵌预览</span><a className="secondary-button small" href={previewUrl} download={selected.file_name || "素材文件"}>下载素材</a></>)}</div>
          <div className="media-detail-file"><strong>{selected.file_name || `${typeLabel(selected.media_type)}素材`}</strong><span>{formatMeta(selected)}</span><small>上传于 {formatTime(selected.created_at)}</small>{selected.caption && <p>{selected.caption}</p>}</div>
          <div className="media-detail-status"><span>审核状态</span><b className={`status-inline ${selected.review_status || "pending"}`}>{statusLabel(selected.review_status || "pending")}</b>{selected.review_note && <p>上次备注：{selected.review_note}</p>}</div>
          {(selected.review_status || "pending") !== "approved" && <label className="form-field media-reject-field"><span>驳回原因</span><textarea ref={rejectNoteRef} onFocus={keepRejectNoteVisible} value={note} onChange={(event) => setNote(event.target.value)} placeholder="说明需要修改的地方" rows={3} /></label>}
          {alternatives.length > 0 && <div className="media-replace-section"><label className="form-field"><span>替换为其他素材</span><select value={replacement} onChange={(event) => setReplacement(event.target.value)}><option value="">暂不替换</option>{alternatives.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.file_name || `${typeLabel(candidate.media_type)}素材`}</option>)}</select></label><button type="button" className="secondary-button" onClick={() => void act("replace")} disabled={busy !== null || !replacement}>{busy === "replace" ? "替换中…" : "确认替换"}</button></div>}
          {error && <div className="error-banner" role="alert">{error}</div>}
        </div>
        <footer className="media-detail-actions">{(selected.review_status || "pending") !== "approved" && <button type="button" className="primary-button" onClick={() => void act("approved")} disabled={busy !== null}>{busy === "approved" ? "处理中…" : "通过素材"}</button>}{(selected.review_status || "pending") !== "approved" && <button type="button" className="danger-button" onClick={() => void act("rejected")} disabled={busy !== null}>{busy === "rejected" ? "处理中…" : "驳回素材"}</button>}</footer>
      </aside>
    </div>}
  </>;
}
