import { useState } from "react";

type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel?: string;
  resolve: (confirmed: boolean) => void;
};

export function ConfirmDialog({ open, title, description, confirmLabel = "确认操作", onCancel, onConfirm }: { open: boolean; title: string; description: string; confirmLabel?: string; onCancel: () => void; onConfirm: () => void }) {
  if (!open) return null;
  return <div className="confirm-dialog-backdrop" role="presentation" onMouseDown={onCancel}><section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" onMouseDown={(event) => event.stopPropagation()}><div className="confirm-dialog-kicker">HIGH IMPACT ACTION</div><h2 id="confirm-dialog-title">{title}</h2><p>{description}</p><div className="confirm-dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>取消</button><button type="button" className="primary-button danger-confirm-button" onClick={onConfirm}>{confirmLabel}</button></div></section></div>;
}

export function useConfirmDialog() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const confirm = (next: Omit<ConfirmRequest, "resolve">) => new Promise<boolean>((resolve) => setRequest({ ...next, resolve }));
  const close = (confirmed: boolean) => { if (!request) return; request.resolve(confirmed); setRequest(null); };
  const dialog = <ConfirmDialog open={Boolean(request)} title={request?.title ?? "确认操作"} description={request?.description ?? ""} confirmLabel={request?.confirmLabel} onCancel={() => close(false)} onConfirm={() => close(true)} />;
  return { confirm, dialog };
}
