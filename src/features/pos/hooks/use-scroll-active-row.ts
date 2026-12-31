import { useEffect, useRef } from "react";

// Keeps the row picked with the arrow keys visible inside its scrolling list.
export function useScrollActiveRow<T extends HTMLElement>(activeIndex: number, enabled: boolean) {
  const listRef = useRef<T>(null);

  useEffect(() => {
    if (!enabled) return;
    const row = listRef.current?.querySelector<HTMLElement>("[data-active='true']");
    row?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, enabled]);

  return listRef;
}
