import { useEffect, useRef } from "react";
import type { MutableRefObject, ReactNode, RefObject } from "react";
import { getFocusableElements } from "../lib/accessibility";

type SheetProps = {
  open: boolean;
  id: string;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  overlayClassName?: string;
  panelClassName?: string;
  closeLabel?: string;
  initialFocusRef?: RefObject<HTMLElement>;
  returnFocusRef?: RefObject<HTMLElement>;
  returnFocusOnCloseRef?: MutableRefObject<boolean>;
  lockClassName?: string;
};

export default function Sheet({ open, id, labelledBy, onClose, children, overlayClassName = "", panelClassName = "", closeLabel = "关闭面板", initialFocusRef, returnFocusRef, returnFocusOnCloseRef, lockClassName = "app-sheet-open" }: SheetProps) {
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.documentElement.classList.add(lockClassName);
    document.body.classList.add(lockClassName);
    const frame = window.requestAnimationFrame(() => (initialFocusRef?.current ?? panelRef.current)?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = getFocusableElements(panelRef.current);
      if (!focusable.length) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.documentElement.classList.remove(lockClassName);
      document.body.classList.remove(lockClassName);
      const restore = returnFocusOnCloseRef?.current ?? true;
      const target = returnFocusRef?.current ?? previouslyFocused;
      if (restore && target?.isConnected) target.focus();
      if (returnFocusOnCloseRef) returnFocusOnCloseRef.current = true;
    };
  }, [open, initialFocusRef, returnFocusRef, returnFocusOnCloseRef, lockClassName]);

  if (!open) return null;
  return <div className={`app-sheet-overlay${overlayClassName ? ` ${overlayClassName}` : ""}`}>
    <button type="button" className="app-sheet-backdrop" aria-label={closeLabel} onClick={() => onCloseRef.current()} />
    <section ref={panelRef} id={id} className={`app-sheet-panel${panelClassName ? ` ${panelClassName}` : ""}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
      {children}
    </section>
  </div>;
}
