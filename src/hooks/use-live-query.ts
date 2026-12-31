"use client";

import { useEffect, useState } from "react";
import { liveQuery } from "dexie";

// Runs a Dexie query again whenever the data it read changes. undefined until the first
// result. Pass a stable function (module level or useCallback).
export function useLiveQuery<T>(query: () => Promise<T>) {
  const [value, setValue] = useState<T>();

  useEffect(() => {
    const subscription = liveQuery(query).subscribe({ next: setValue, error: () => undefined });
    return () => subscription.unsubscribe();
  }, [query]);

  return value;
}
