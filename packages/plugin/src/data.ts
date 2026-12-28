// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type {
  DeveloperOperationInputs,
  DeveloperOperationOutputs,
  ScriptJson,
} from "../generated/guest.js";

type IndexedQuery = DeveloperOperationInputs["core.collection-query"];
type Batch = DeveloperOperationInputs["core.collection-batch"];
type IndexedTransaction = DeveloperOperationInputs["core.collection-transaction"];
export type DataEntry<T> = { key: string; revision: number; value: T };
export type BatchReceipt = DeveloperOperationOutputs["core.collection-batch"];
type Scalar = string | number | boolean;
type IndexName<T> = keyof T & string;
type Change = IndexedTransaction["changes"][number];
export type ImportRow<T = ScriptJson> = Omit<NonNullable<Batch["rows"]>[number], "value"> & {
  value: T;
};
export type CollectionBatch<T> = Omit<Batch, "collection" | "rows"> & {
  rows?: readonly ImportRow<T>[];
};
export type CollectionTransaction<T> = Omit<IndexedTransaction, "collection" | "changes"> & {
  changes: readonly (
    | Extract<Change, { type: "delete" }>
    | (Omit<Extract<Change, { type: "set" }>, "value"> & { value: T })
  )[];
};
export type CollectionPage<T> = Omit<
  DeveloperOperationOutputs["core.collection-query"],
  "entries"
> & { entries: DataEntry<T>[] };
type QueryFilter<Index extends string, Value> = {
  index: Index;
  equal?: Value;
} & (Value extends number
  ? { minimum?: number; maximum?: number }
  : { minimum?: never; maximum?: never });
export type CollectionQuery<T, Index extends IndexName<T> = IndexName<T>> = Partial<
  Pick<IndexedQuery, "cursor" | "limit" | "order" | "rankKey">
> &
  (QueryFilter<"$key", string> | { [K in Index]: QueryFilter<K, Extract<T[K], Scalar>> }[Index]);

export type DataInvoke = {
  (
    operation: "core.collection-query",
    input: IndexedQuery,
  ): Promise<DeveloperOperationOutputs["core.collection-query"]>;
  (operation: "core.collection-batch", input: Batch): Promise<BatchReceipt>;
  (
    operation: "core.collection-transaction",
    input: IndexedTransaction,
  ): Promise<DeveloperOperationOutputs["core.collection-transaction"]>;
};

/** Decode at the boundary so a stale model or unexpected backup never becomes a typed row by assertion. */
export function indexedCollection<
  T extends { [K in keyof T]: Scalar },
  const Index extends IndexName<T> = IndexName<T>,
>(name: string, invoke: DataInvoke, decode: (value: ScriptJson) => T, indexes?: readonly Index[]) {
  const permitted = indexes && new Set<string>(indexes);
  async function query(options: CollectionQuery<T, Index>): Promise<CollectionPage<T>> {
    if (options.index !== "$key" && permitted && !permitted.has(options.index))
      throw Error("Select a declared index or $key.");
    const page = await invoke("core.collection-query", {
      order: "asc",
      limit: 20,
      cursor: "",
      ...options,
      collection: name,
    });
    return { ...page, entries: page.entries.map((row) => ({ ...row, value: decode(row.value) })) };
  }
  async function* pages(options: CollectionQuery<T, Index>) {
    let cursor = options.cursor ?? "";
    for (;;) {
      const page = await query({ ...options, cursor });
      yield page;
      if (page.nextCursor === null) return;
      if (page.nextCursor === cursor) throw Error("Collection cursor did not advance.");
      cursor = page.nextCursor;
    }
  }
  return {
    query,
    pages,
    transact: ({ changes, ...operation }: CollectionTransaction<T>) =>
      invoke("core.collection-transaction", {
        ...operation,
        changes: [...changes],
        collection: name,
      }),
    batch: ({ rows, ...operation }: CollectionBatch<T>) =>
      invoke("core.collection-batch", {
        ...operation,
        ...(rows ? { rows: [...rows] } : {}),
        collection: name,
      }),
  };
}

/** Read only the versioned projection selected for this installation in Apps.
 * On a stale page the host rejects the cursor. Start the next refresh from the beginning. */
export function publishedView<T>(
  appId: string,
  slot: string,
  invoke: (
    operation: "core.view-query",
    input: DeveloperOperationInputs["core.view-query"],
  ) => Promise<DeveloperOperationOutputs["core.view-query"]>,
  decode: (value: ScriptJson) => T,
) {
  async function page(options: { cursor?: string; limit?: number; order?: "asc" | "desc" } = {}) {
    const result = await invoke("core.view-query", {
      appId,
      slot,
      limit: options.limit ?? 20,
      cursor: options.cursor ?? "",
      order: options.order ?? "asc",
    });
    return {
      ...result,
      entries: result.entries.map((row) => ({ ...row, value: decode(row.value) })),
    };
  }
  async function* pages(options: { limit?: number; order?: "asc" | "desc" } = {}) {
    let cursor = "",
      revision: number | undefined;
    do {
      const result = await page({ ...options, cursor });
      if (revision !== undefined && result.revision !== revision)
        throw Error("The view changed. Refresh from the first page.");
      revision = result.revision;
      if (result.nextCursor === cursor) throw Error("The view cursor did not advance.");
      yield result;
      if (result.nextCursor === null) return;
      cursor = result.nextCursor;
    } while (cursor);
  }
  return { page, pages };
}

/** Read a package action observation. The envelope grants no privileges to the source viewer. */
export function actionObservation(fields: Readonly<Record<string, unknown>>) {
  const { observedSlot, actionId, runId, revision, status, occurredAt } = fields;
  if (
    typeof observedSlot !== "string" ||
    !observedSlot ||
    typeof actionId !== "string" ||
    !actionId ||
    typeof runId !== "string" ||
    !runId ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof occurredAt !== "number" ||
    !Number.isSafeInteger(occurredAt) ||
    occurredAt < 0 ||
    (status !== "completed" &&
      status !== "failed" &&
      status !== "cancelled" &&
      status !== "interrupted")
  )
    return null;
  return { slot: observedSlot, actionId, runId, revision, status, occurredAt } as const;
}
