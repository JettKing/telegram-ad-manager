type ResourceLoadStatus = "loading" | "loaded" | "error";

type ResourceLoadFeedbackProps = {
  label: string;
  loadState: ResourceLoadStatus;
  loadError: string;
  hasData: boolean;
  onRefresh: () => Promise<void>;
};

export default function ResourceLoadFeedback({ label, loadState, loadError, hasData, onRefresh }: ResourceLoadFeedbackProps) {
  if (loadState === "loaded" || (loadState === "loading" && hasData)) return null;
  if (loadState === "loading") return <div className="form-message" role="status">正在加载{label}…</div>;
  return <div className="error-banner" role="alert">{label}加载失败：{loadError || "请重试。"} <button className="secondary-button small" onClick={() => void onRefresh()}>重试</button></div>;
}
