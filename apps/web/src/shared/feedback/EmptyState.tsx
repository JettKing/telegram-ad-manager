import { Activity, ChevronRight } from "lucide-react";

type EmptyStateProps = { title: string; text: string; action?: string; onClick?: () => void };

export default function EmptyState({ title, text, action, onClick }: EmptyStateProps) {
  return <div className="empty-state"><div className="empty-icon"><Activity size={20} /></div><h3>{title}</h3><p>{text}</p>{action && <button className="secondary-button" onClick={onClick}>{action}<ChevronRight size={15} /></button>}</div>;
}
