import type { SmaRun } from "./SmaReport";

export type HistorySummary = {
  market?: SmaRun["market"];
  currency?: string;
  id: number;
  ticker: string;
  source: string;
  created: string;
  metrics: SmaRun["result"]["metrics"];
};

const maxRuns = 12;

async function historyRequest<T>(
  stores: string[],
  mode: IDBTransactionMode,
  query: (tx: IDBTransaction) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("northstar-hosted-history", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("recent", {
        keyPath: "id",
        autoIncrement: true,
      });
      request.result.createObjectStore("snapshots");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = query(tx);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () =>
        reject(
          tx.error ?? new Error("Browser History transaction was aborted."),
        );
    });
  } finally {
    db.close();
  }
}

export async function listBrowserRuns() {
  const rows = await historyRequest<HistorySummary[]>(
    ["recent"],
    "readonly",
    (tx) => tx.objectStore("recent").getAll(),
  );
  return rows.toReversed();
}

export async function readBrowserRun(id: number) {
  const run = await historyRequest<SmaRun | undefined>(
    ["snapshots"],
    "readonly",
    (tx) => tx.objectStore("snapshots").get(id),
  );
  if (!run) throw new Error("This saved run is no longer in this browser.");
  return run;
}

export function saveBrowserRun(run: SmaRun) {
  return historyRequest(["recent", "snapshots"], "readwrite", (tx) => {
    const recent = tx.objectStore("recent");
    const snapshots = tx.objectStore("snapshots");
    const added = recent.add({
      market: run.market,
      currency: run.currency,
      ticker: run.ticker,
      source: run.source,
      created: new Date().toISOString(),
      metrics: run.result.metrics,
    });
    added.onsuccess = () => {
      snapshots.add(run, added.result);
      const keys = recent.getAllKeys();
      keys.onsuccess = () => {
        for (const id of keys.result.slice(0, -maxRuns)) {
          recent.delete(id);
          snapshots.delete(id);
        }
      };
    };
    return added;
  });
}
