"use client";

import { Badge } from "@/components/ui/badge";
import { useConnectivity } from "@/hooks/use-connectivity";

export function NetworkStatusBadge() {
  const { online, sessionExpired } = useConnectivity();

  if (!online) {
    return <Badge variant="secondary">Offline</Badge>;
  }
  if (sessionExpired) {
    return <Badge variant="destructive">Perlu login ulang</Badge>;
  }
  return <Badge variant="secondary">Online</Badge>;
}
