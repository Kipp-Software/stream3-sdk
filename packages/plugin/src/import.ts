// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperOperationInputs } from "../generated/guest.js";
import type { BatchReceipt, ImportRow } from "./data.js";
type Batch = DeveloperOperationInputs["core.collection-batch"];
export type BulkSource = {
  collection: string;
  /** Derive from the immutable source and mapping. Use a different ID for a different source. */
  jobId: string;
  count: number;
  /** Set only after checking that the saved job refers to the same source. */
  resume?: boolean;
  pageSize?: number;
  signal?: AbortSignal;
  read: (start: number, length: number) => Promise<ImportRow[]> | ImportRow[];
  checkpoint?: (page: BatchReceipt) => Promise<void> | void;
};

/** Acknowledged offsets live on the host. After a lost reply, inspect status before sending more rows. */
export async function importRecords(
  send: (input: Batch) => Promise<BatchReceipt>,
  source: BulkSource,
) {
  const { collection, jobId, count, pageSize = 32, signal } = source;
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 64
  )
    throw Error("Use a positive row count and pages of 1–64 rows.");
  const job = { collection, jobId, mode: "import" as const };
  signal?.throwIfAborted();
  let status = await send({
    ...job,
    command: source.resume ? "status" : "start",
    expectedRevision: 0,
  });
  if (status.processed > count || (status.status === "completed" && status.processed !== count))
    throw Error("The source and saved import have different lengths.");
  if (status.status === "cancelled" && source.resume)
    status = await send({ ...job, command: "resume", expectedRevision: status.revision });
  while (status.status === "running") {
    if (signal?.aborted)
      return send({ ...job, command: "cancel", expectedRevision: status.revision });
    const offset = status.processed;
    const size = Math.min(count - offset, pageSize);
    const rows = await source.read(offset, size);
    if (!size || rows.length !== size) throw Error("The source changed during import.");
    if (signal?.aborted)
      return send({ ...job, command: "cancel", expectedRevision: status.revision });
    status = await send({
      ...job,
      command: "advance",
      expectedRevision: status.revision,
      rows,
      final: offset + size === count,
    });
    if (status.processed !== offset + size) throw Error("Unexpected saved import offset.");
    await source.checkpoint?.(status);
  }
  return status;
}
