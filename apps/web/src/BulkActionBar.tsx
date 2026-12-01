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
  return <div className="bulk-action-bar">
    <label>
      <input type="checkbox" checked={totalCount > 0 && selectedCount === totalCount} onChange={(event) => onSelectAll(event.target.checked)} />
      {label}
    </label>
    <span>已选 {selectedCount} 项</span>
    {actions.map((action) => <button key={action.label} className="secondary-button small" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>)}
  </div>;
}
