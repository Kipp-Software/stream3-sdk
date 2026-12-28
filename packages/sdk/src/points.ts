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

export type PointsOperation =
  | "core.audience-query"
  | "points.definitions"
  | "points.selected"
  | "points.rank"
  | "points.cutoff"
  | "points.preview-bulk"
  | "points.update-bulk"
  | "points.award-audience"
  | "points.award-cutoff"
  | "points.review-remaining"
  | "points.commit-payout"
  | "points.cancel-payout"
  | "points.payout-job"
  | "points.payout-rules"
  | "points.payout-state";
type Execute = <K extends PointsOperation>(
  submission: TypedOperationSubmission<K>,
  options?: WaitOptions,
) => Promise<DeveloperOperationOutput<K>>;
type Paged<T> = T extends { cursor: string; limit: number }
  ? Omit<T, "cursor" | "limit"> & Partial<Pick<T, "cursor" | "limit">>
  : never;
export type AudienceQuery = Paged<DeveloperOperationInput<"core.audience-query">>;
export type PointsCutoff = Paged<DeveloperOperationInput<"points.cutoff">>;
export type PointsPlan = DeveloperOperationInput<"points.preview-bulk">;

export type PayoutProgress = DeveloperOperationOutput<"points.payout-job">;
type PayoutKey = DeveloperOperationInput<"points.payout-job">;
type PayoutApproval = DeveloperOperationInput<"points.commit-payout">;
const paymentKey = ({ definition, platform, jobId }: PayoutKey) => ({
  definition,
  platform,
  jobId,
});
const paymentApproval = (job: PayoutApproval) => ({ ...paymentKey(job), preview: job.preview });

/** Each page includes platform and userIds for selected reads and bulk updates. */
export function audiencePages(execute: Execute) {
  return (input: AudienceQuery, options?: WaitOptions) => {
    const selection = structuredClone(input);
    return pages(
      selection.cursor ?? "",
      (cursor) =>
        execute(
          operationSubmission("core.audience-query", {
            ...selection,
            limit: selection.limit ?? 40,
            cursor: cursor ?? "",
          }),
          options,
        ),
      (page) => page.nextCursor,
      options?.signal,
    );
  };
}

export function pointsWorkflows(execute: Execute) {
  const preview = (plan: PointsPlan, options?: WaitOptions) =>
    execute(operationSubmission("points.preview-bulk", plan), options);
  const commit = (input: DeveloperOperationInput<"points.update-bulk">, options?: WaitOptions) =>
    execute(operationSubmission("points.update-bulk", input), options);
  return {
    definitions: (options?: WaitOptions) =>
      execute(operationSubmission("points.definitions"), options),
    rank: (input: DeveloperOperationInput<"points.rank">, options?: WaitOptions) =>
      execute(operationSubmission("points.rank", input), options),
    selected: (input: DeveloperOperationInput<"points.selected">, options?: WaitOptions) =>
      execute(operationSubmission("points.selected", input), options),
    /** Changes to balances invalidate a cursor. Restart to read a fresh ranking. */
    cutoff: (input: PointsCutoff, options?: WaitOptions) => {
      const selection = structuredClone(input);
      return pages(
        selection.cursor ?? "",
        (cursor) =>
          execute(
            operationSubmission("points.cutoff", {
              ...selection,
              limit: selection.limit ?? 40,
              cursor: cursor ?? "",
            }),
            options,
          ),
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    preview,
    commit,
    /** Review the change set, then explicitly submit the exact plan and original preview. */
    async prepare(input: PointsPlan, options?: WaitOptions) {
      const plan = structuredClone(input);
      const review = await preview(plan, options);
      const approved = { ...plan, preview: review.preview };
      return { review, commit: (options?: WaitOptions) => commit(approved, options) };
    },
    /** Freeze every matching viewer in the supplied audience snapshot, including later pages. */
    awardAudience: (
      input: DeveloperOperationInput<"points.award-audience">,
      options?: WaitOptions,
    ) => execute(operationSubmission("points.award-audience", input), options),
    /** Evaluate the entire cutoff before any balance changes. Use mode "review" to inspect totals first. */
    awardCutoff: (input: DeveloperOperationInput<"points.award-cutoff">, options?: WaitOptions) =>
      execute(operationSubmission("points.award-cutoff", input), options),
    /** Pass an award result, or recover by the same definition, platform and jobId. */
    payoutJob: (key: PayoutKey, options?: WaitOptions) =>
      execute(operationSubmission("points.payout-job", paymentKey(key)), options),
    /** Requote the frozen unpaid pages after a conflict. A new explicit commit is required. */
    reviewRemaining: (job: PayoutApproval, options?: WaitOptions) =>
      execute(operationSubmission("points.review-remaining", paymentApproval(job)), options),
    commitPayout: (review: PayoutApproval, options?: WaitOptions) =>
      execute(operationSubmission("points.commit-payout", paymentApproval(review)), options),
    /** Cancels outstanding pages. Already committed recipients keep their awards. */
    cancelPayout: (review: PayoutApproval, options?: WaitOptions) =>
      execute(operationSubmission("points.cancel-payout", paymentApproval(review)), options),
    payoutRules: (input: DeveloperOperationInput<"points.payout-rules">, options?: WaitOptions) =>
      execute(operationSubmission("points.payout-rules", input), options),
    setPayoutState: (
      input: DeveloperOperationInput<"points.payout-state">,
      options?: WaitOptions,
    ) => execute(operationSubmission("points.payout-state", input), options),
  };
}
