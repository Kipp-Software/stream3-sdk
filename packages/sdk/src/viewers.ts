// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { WaitOptions } from "./client.js";
import { pages } from "./accounts.js";
import {
  operationSubmission,
  type TypedOperationSubmission,
  type DeveloperOperationInput,
  type DeveloperOperationOutput,
} from "./operations.js";

export type ViewerOperation = "core.viewer-query" | "core.viewer-batch";
type Execute = <K extends ViewerOperation>(
  submission: TypedOperationSubmission<K>,
  options?: WaitOptions,
) => Promise<DeveloperOperationOutput<K>>;
type RawQuery = DeveloperOperationInput<"core.viewer-query">;
type Selected = Extract<RawQuery["population"], `selected-${string}`>;
type Selection =
  | { population: Selected; userIds: string[] }
  | { population: Exclude<RawQuery["population"], Selected>; userIds?: never };
export type ViewerQuery = Omit<RawQuery, "population" | "userIds" | "cursor" | "limit" | "order"> &
  Selection &
  Partial<Pick<RawQuery, "cursor" | "limit" | "order">>;
export type ViewerPage = DeveloperOperationOutput<"core.viewer-query">;
type Batch = DeveloperOperationInput<"core.viewer-batch">;
type Plan<T extends Batch> = T extends Batch
  ? Omit<T, "command" | "expectedRevision" | "afterConflict"> & Selection
  : never;
export type ViewerPlan = Plan<Batch>;
export type ViewerProgress = DeveloperOperationOutput<"core.viewer-batch">;

/** All operations run through the same granted receipt and wait path. */
export function viewerWorkflows(execute: Execute) {
  function query(input: ViewerQuery, options?: WaitOptions) {
    return execute(
      operationSubmission("core.viewer-query", {
        cursor: "",
        order: "id",
        limit: input.includeAliases ? 5 : 20,
        ...input,
      }),
      options,
    );
  }
  return {
    query,
    /** Read a frozen selection lazily. Resume with the last nextCursor. */
    pages: (input: ViewerQuery, options?: WaitOptions) => {
      const selection = structuredClone(input);
      return pages(
        input.cursor ?? "",
        (cursor) => query({ ...selection, cursor: cursor ?? "" }, options),
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    /** Pin an immutable plan. Run directly or preview and commit after review. */
    batch: (input: ViewerPlan) => {
      const plan = structuredClone(input);
      function send(
        command: Batch["command"],
        expectedRevision: number,
        options?: WaitOptions,
        afterConflict?: string,
      ) {
        const operation: Batch = {
          ...plan,
          command,
          expectedRevision,
          ...(afterConflict === undefined ? {} : { afterConflict }),
        };
        return execute(operationSubmission("core.viewer-batch", operation), options);
      }
      const mutate =
        (command: "commit" | "advance" | "cancel" | "resume" | "discard") =>
        (progress: Pick<ViewerProgress, "revision">, options?: WaitOptions) =>
          send(command, progress.revision, options);
      const advance = mutate("advance");
      return {
        /** Hand the job to Live. Use status() to follow it after this call returns. */
        run: (options?: WaitOptions) => send("run", 0, options),
        /** Freeze the targets without writing. Check total and capacity before commit. */
        start: (options?: WaitOptions) => send("start", 0, options),
        status: (options?: WaitOptions) => send("status", 0, options),
        commit: mutate("commit"),
        advance,
        cancel: mutate("cancel"),
        resume: mutate("resume"),
        discard: mutate("discard"),
        /** One transaction per request. Stop iteration to pause after any page.
         * Recover a lost reply with status(), never by silently retrying. */
        async *advancePages(initial: ViewerProgress, options?: WaitOptions) {
          let progress = initial;
          while (progress.status === "running") {
            if (progress.managed)
              throw Error("Live owns this job. Inspect its status or cancel first.");
            options?.signal?.throwIfAborted();
            const next = await advance(progress, options);
            if (next.revision <= progress.revision || next.processed <= progress.processed)
              throw Error("Viewer batch did not advance. Inspect its status.");
            progress = next;
            yield progress;
          }
        },
        conflicts: (options?: WaitOptions) =>
          pages<ViewerProgress, string>(
            "",
            (cursor) => send("status", 0, options, cursor),
            (page) => page.nextConflict,
            options?.signal,
          ),
      };
    },
  };
}
