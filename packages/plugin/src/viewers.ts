// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** A provider's stable user ID is opaque. Never fall back to a mutable login. */
export function viewerKey(platform: string, userId: string) {
  if (
    !/^[a-z][a-z0-9_-]{0,31}$/.test(platform) ||
    !userId ||
    userId.trim() !== userId ||
    userId.length > 128
  )
    throw Error("Supply a provider and a stable user ID");
  return platform + ":" + userId;
}
export function recordName(previous: readonly string[], name: string, limit = 8) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 64)
    throw Error("Keep between 1 and 64 aliases");
  const next = name.trim().normalize("NFC");
  if (!next || next.length > 128) throw Error("Supply a short display name");
  return [next, ...previous.filter((value) => value.normalize("NFC") !== next)].slice(0, limit);
}

import type { DeveloperOperationInputs, DeveloperOperationOutputs } from "../generated/guest.js";
import type { ImmutableGuestValue } from "./guest.js";
export type ViewerPage = DeveloperOperationOutputs["core.viewer-query"];
export type ViewerProgress = DeveloperOperationOutputs["core.viewer-batch"];

type Selection = DeveloperOperationInputs["core.viewer-batch"]["population"];
type Selected = Extract<Selection, `selected-${string}`>;
type Plan<T> = T extends unknown
  ? Omit<T, "command" | "expectedRevision" | "afterConflict"> &
      (
        | { population: Selected; userIds: readonly string[] }
        | { population: Exclude<Selection, Selected>; userIds?: never }
      )
  : never;
export type ViewerPlan = Plan<ImmutableGuestValue<DeveloperOperationInputs["core.viewer-batch"]>>;

/** Build calls with the exact reviewed literals for ctx.operations.invoke.
 * A single run or commit hands off all remaining pages to Live. */
export function viewerJob<const T extends ViewerPlan>(plan: T) {
  const change =
    <C extends "commit" | "cancel" | "resume" | "advance" | "discard">(command: C) =>
    (progress: Pick<ViewerProgress, "revision">) => ({
      ...plan,
      command,
      expectedRevision: progress.revision,
    });
  return {
    run: () => ({ ...plan, command: "run" as const, expectedRevision: 0 }),
    start: () => ({ ...plan, command: "start" as const, expectedRevision: 0 }),
    status: (afterConflict?: string) => ({
      ...plan,
      command: "status" as const,
      expectedRevision: 0,
      ...(afterConflict === undefined ? {} : { afterConflict }),
    }),
    commit: change("commit"),
    cancel: change("cancel"),
    resume: change("resume"),
    advance: change("advance"),
    discard: change("discard"),
  };
}

/** Supply a closure over the step's scoped invoke. Only consumed pages run. */
export async function* viewerPages(load: (cursor: string) => Promise<ViewerPage>, cursor = "") {
  const seen = new Set<string>();
  for (let page = 0; page < 10000; page++) {
    if (seen.has(cursor)) throw Error("Viewer cursor repeated. Refresh the selection.");
    seen.add(cursor);
    const result = await load(cursor);
    yield result;
    if (result.nextCursor === null) return;
    cursor = result.nextCursor;
  }
  throw Error("Viewer page limit reached. Resume with nextCursor.");
}

/** Advance a reviewed job one transaction at a time. Keep the job ID and
 * recover an interrupted invocation with status in the next step. */
export async function* viewerProgress(
  initial: ViewerProgress,
  advance: (expectedRevision: number) => Promise<ViewerProgress>,
) {
  let progress = initial;
  while (progress.status === "running") {
    if (progress.managed) throw Error("Live owns this job. Inspect its status or cancel first.");
    const next = await advance(progress.revision);
    if (next.revision <= progress.revision || next.processed <= progress.processed)
      throw Error("Viewer batch did not advance. Inspect its status.");
    progress = next;
    yield progress;
  }
}
