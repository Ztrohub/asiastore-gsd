"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  restoreTransactionHistory,
  softDeleteTransactionHistory,
  updateTransactionHistory,
  type TransactionHistoryEditableInput,
} from "@/features/pos/lib/transaction-history-update";
import {
  fetchPosTransactionsPage,
  getDefaultPosTransactionFilters,
  isBeyondLocalHistory,
  keepTransactionLocally,
  listLocalPosTransactionsPage,
  syncPosTransactionsFromServer,
} from "@/lib/offline/pos-transaction-history";
import { type PosTransactionRecord } from "@/lib/offline/db";

const DEFAULT_PAGE_SIZE = 10;

export function usePosTransactions() {
  const defaults = getDefaultPosTransactionFilters();
  const [rows, setRows] = useState<PosTransactionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasPreviousPage, setHasPreviousPage] = useState(false);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [historyIncomplete, setHistoryIncomplete] = useState(false);
  const [dateFrom, setDateFromState] = useState(defaults.dateFrom);
  const [dateTo, setDateToState] = useState(defaults.dateTo);

  // A slow answer for an earlier date or page must not replace a newer one.
  const latestRequest = useRef(0);

  const loadPage = useCallback(async () => {
    latestRequest.current += 1;
    const requestId = latestRequest.current;
    const request = { dateFrom, dateTo, page, pageSize: DEFAULT_PAGE_SIZE };
    // The device keeps the last 90 days. Older dates come from the server when online.
    const isOld = isBeyondLocalHistory(request);
    const remote =
      isOld && navigator.onLine
        ? await fetchPosTransactionsPage(request).catch(() => undefined)
        : undefined;
    const result = remote ?? (await listLocalPosTransactionsPage(request));
    if (requestId !== latestRequest.current) return;
    setHistoryIncomplete(isOld && !remote);
    setRows(result.rows);
    setHasPreviousPage(result.hasPreviousPage);
    setHasNextPage(result.hasNextPage);
  }, [dateFrom, dateTo, page]);

  const reload = useCallback(async () => {
    setSyncing(true);
    try {
      if (navigator.onLine) {
        await syncPosTransactionsFromServer();
      }
      await loadPage();
    } finally {
      setSyncing(false);
    }
  }, [loadPage]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await loadPage();
      } catch {
        // Keep best-effort local loading behavior.
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [loadPage]);

  useEffect(() => {
    if (!navigator.onLine) {
      return;
    }

    const timer = window.setTimeout(() => {
      reload().catch(() => undefined);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [reload]);

  useEffect(() => {
    const handleOnline = () => {
      reload().catch(() => undefined);
    };

    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [reload]);

  const setDateFrom = useCallback((value: string) => {
    setPage(1);
    setDateFromState(value);
  }, []);

  const setDateTo = useCallback((value: string) => {
    setPage(1);
    setDateToState(value);
  }, []);

  const goToPreviousPage = useCallback(() => {
    setPage((current) => Math.max(1, current - 1));
  }, []);

  const goToNextPage = useCallback(() => {
    setPage((current) => current + 1);
  }, []);

  // A row from older history must be on the device before it can be changed here.
  const keepRowLocally = useCallback(
    async (id_transaksi: string) => {
      const row = rows.find((item) => item.id_transaksi === id_transaksi);
      if (row) await keepTransactionLocally(row);
    },
    [rows],
  );

  const updateTransaction = useCallback(
    async (input: TransactionHistoryEditableInput) => {
      await keepRowLocally(input.id_transaksi);
      const result = await updateTransactionHistory(input);
      await loadPage();
      return result;
    },
    [keepRowLocally, loadPage],
  );

  const softDeleteTransaction = useCallback(
    async (id_transaksi: string) => {
      await keepRowLocally(id_transaksi);
      const result = await softDeleteTransactionHistory(id_transaksi);
      await loadPage();
      return result;
    },
    [keepRowLocally, loadPage],
  );

  const restoreTransaction = useCallback(
    async (id_transaksi: string) => {
      await keepRowLocally(id_transaksi);
      const result = await restoreTransactionHistory(id_transaksi);
      await loadPage();
      return result;
    },
    [keepRowLocally, loadPage],
  );

  return {
    rows,
    loading,
    syncing,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    hasPreviousPage,
    hasNextPage,
    historyIncomplete,
    dateFrom,
    dateTo,
    setDateFrom,
    setDateTo,
    goToPreviousPage,
    goToNextPage,
    reload,
    updateTransaction,
    softDeleteTransaction,
    restoreTransaction,
  };
}
