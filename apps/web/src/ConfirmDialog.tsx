import { useEffect, useRef, useState } from "react";

type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel?: string;
  resolve: (confirmed: boolean) => void;
};

type DialogAction = () => void;

export function ConfirmDialog({ open, title, description, confirmLabel = "确认操作", onCancel, onConfirm }: { open: boolean; title: string; description: string; confirmLabel?: string; onCancel: DialogAction; onConfirm: DialogAction }) {
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef({ onCancel, onConfirm });
  actionsRef.current = { onCancel, onConfirm };

  useEffect(() => {
    if (!open) return;
    const scrollLockTargets = [document.documentElement, document.body];
    const scrollLockProperties = ["overflow", "overscroll-behavior"];
    const previousScrollStyles = scrollLockTargets.flatMap((element) =>
      scrollLockProperties.map((property) => ({
        element,
        property,
        value: element.style.getPropertyValue(property),
        priority: element.style.getPropertyPriority(property),
      })),
    );
    for (const element of scrollLockTargets) {
      element.style.setProperty("overflow", "hidden");
      element.style.setProperty("overscroll-behavior", "none");
    }
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => cancelButtonRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        actionsRef.current.onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      for (const { element, property, value, priority } of previousScrollStyles) {
        if (value) element.style.setProperty(property, value, priority);
        else element.style.removeProperty(property);
      }
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [open]);

  if (!open) return null;
  return <div className="confirm-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <section ref={dialogRef} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-description" tabIndex={-1}>
      <div className="confirm-dialog-kicker">HIGH IMPACT ACTION</div>
      <h2 id="confirm-dialog-title">{title}</h2>
      <p id="confirm-dialog-description">{description}</p>
      <div className="confirm-dialog-actions">
        <button ref={cancelButtonRef} type="button" className="secondary-button" onClick={onCancel}>取消</button>
        <button type="button" className="primary-button danger-confirm-button" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </section>
  </div>;
}

export function useConfirmDialog() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const confirm = (next: Omit<ConfirmRequest, "resolve">) => new Promise<boolean>((resolve) => setRequest({ ...next, resolve }));
  const close = (confirmed: boolean) => { if (!request) return; request.resolve(confirmed); setRequest(null); };
  const dialog = <ConfirmDialog open={Boolean(request)} title={request?.title ?? "确认操作"} description={request?.description ?? ""} confirmLabel={request?.confirmLabel} onCancel={() => close(false)} onConfirm={() => close(true)} />;
  return { confirm, dialog };
}
