import { useEffect, useRef } from "react";

type BulkAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

type Props = {
  label: string;
  selectedCount: number;
  totalCount: number;
  onSelectAll: (selected: boolean) => void;
  actions: BulkAction[];
};

export default function BulkActionBar({ label, selectedCount, totalCount, onSelectAll, actions }: Props) {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const allSelected = totalCount > 0 && selectedCount >= totalCount;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected;
  }, [selectedCount, allSelected]);

  return <div className="bulk-action-bar">
    <label>
      <input ref={selectAllRef} type="checkbox" checked={allSelected} disabled={totalCount === 0} aria-label={allSelected ? `取消全选${label}` : `全选${label}`} onChange={(event) => onSelectAll(event.target.checked)} />
      {label}
    </label>
    <span role="status" aria-live="polite">已选 {selectedCount} / {totalCount} 项</span>
    {actions.map((action) => <button type="button" key={action.label} className="secondary-button small" disabled={action.disabled || selectedCount === 0} onClick={action.onClick}>{action.label}</button>)}
  </div>;
}
