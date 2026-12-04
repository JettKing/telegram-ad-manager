import type { Key, ReactNode } from "react";

type ResponsiveListProps<Item> = {
  ariaLabel: string;
  items: readonly Item[];
  getKey: (item: Item, index: number) => Key;
  renderItem: (item: Item, index: number) => ReactNode;
  className?: string;
};

export default function ResponsiveList<Item>({ ariaLabel, items, getKey, renderItem, className = "" }: ResponsiveListProps<Item>) {
  return <ul className={`app-responsive-list${className ? ` ${className}` : ""}`} aria-label={ariaLabel}>
    {items.map((item, index) => <li key={getKey(item, index)}>{renderItem(item, index)}</li>)}
  </ul>;
}
