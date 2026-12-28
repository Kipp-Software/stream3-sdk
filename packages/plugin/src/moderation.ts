// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperOperationInputs, DeveloperOperationOutputs } from "../generated/guest.js";

export type ModerationTarget = {
  platform: "twitch" | "youtube" | "kick";
  channel: string;
  user: string;
  at: number;
};
export type ModerationEvidence = ModerationTarget & {
  protection: "protected" | "unknown" | "clear";
};
export type Review = {
  code: string;
  at: number;
  action: "timeout" | "ban";
  duration: number;
  targets: ModerationTarget[];
};
type Outcome = "pending" | "confirmed" | "uncertain" | "skipped";
type CaseWrite = DeveloperOperationInputs["core.collection-mutate"];
type InvokeCases = (
  id: "core.collection-mutate",
  input: CaseWrite,
) => Promise<DeveloperOperationOutputs["core.collection-mutate"]>;

export function moderationSubject(target: ModerationTarget) {
  if (
    !["twitch", "youtube", "kick"].includes(target.platform) ||
    ![target.channel, target.user].every(
      (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(s),
    ) ||
    !Number.isSafeInteger(target.at) ||
    target.at < 0
  )
    throw Error("Use an observed account, user ID and time");
  return [target.platform, target.channel, target.user].join(":");
}

/** Pure simulation. Missing facts never imply eligibility. */
export function moderationPolicy(
  target: ModerationTarget,
  current: ModerationEvidence | null,
  now: number,
) {
  if (
    !current ||
    moderationSubject(target) !== moderationSubject(current) ||
    current.at !== target.at
  )
    return "changed";
  if (!Number.isSafeInteger(now) || now < target.at || now - target.at >= 300000) return "stale";
  if (target.user === target.channel || current.protection === "protected") return "protected";
  return current.protection === "clear" ? "eligible" : "unknown";
}

/** Reserve a single incident by revision before a provider call. Never persist raw chat. */
export function moderationCases(collection: string, invoke: InvokeCases) {
  return {
    async record(
      target: ModerationTarget,
      incident: string,
      action: "warn" | "review" | "timeout" | "ban",
      status: Outcome,
      expectedRevision = 0,
    ) {
      const subject = moderationSubject(target);
      if (!incident || incident.length > 100)
        throw Error("Use a stable incident key of up to 100 characters");
      const value = {
        subject,
        at: target.at,
        action,
        status,
        ...(status === "confirmed" && action === "warn" ? { strike: subject } : {}),
      };
      const result = await invoke("core.collection-mutate", {
        collection,
        changes: [{ type: "set", key: incident, value, expectedRevision }],
      });
      return result.revision;
    },
  };
}

/** One bounded manual approval. The caller owns its immutable snapshot, the
 * permissioned provider operations and a serialized queue. Recheck each target.
 * An interrupted write remains pending and blocks further attempts for that ID. */
export function applyModerationReview(
  review: Review,
  code: string,
  clock: () => number,
  cases: ReturnType<typeof moderationCases>,
  recheck: (target: ModerationTarget) => Promise<ModerationEvidence | null>,
  send: (target: ModerationTarget, action: Review["action"], duration: number) => Promise<boolean>,
) {
  const { targets, at, action, duration } = review;
  if (
    !code ||
    code !== review.code ||
    !Number.isSafeInteger(at) ||
    !["ban", "timeout"].includes(action) ||
    !Number.isSafeInteger(duration) ||
    duration < 1 ||
    duration > 3600 ||
    !targets.length ||
    targets.length > 5 ||
    new Set(targets.map(moderationSubject)).size !== targets.length ||
    targets.some(
      (t) => t.platform !== targets[0].platform || t.channel !== targets[0].channel || t.at > at,
    )
  )
    throw Error("Review 1–5 distinct targets from one channel");
  return (async () => {
    const outcomes: { user: string; status: Outcome; reason: string }[] = [];
    for (const target of targets) {
      const key = moderationSubject(target) + ":" + target.at;
      const within = (now: number) => Number.isSafeInteger(now) && now >= at && now - at < 60000;
      let reason: string = "expired";
      if (within(clock())) {
        try {
          reason = moderationPolicy(target, await recheck(target), clock());
        } catch {
          reason = "unknown";
        }
      }
      if (reason !== "eligible" || !within(clock())) {
        outcomes.push({
          user: target.user,
          status: "skipped",
          reason: reason === "eligible" ? "expired" : reason,
        });
        continue;
      }
      let revision: number;
      try {
        revision = await cases.record(target, key, action, "pending");
      } catch {
        outcomes.push({
          user: target.user,
          status: "skipped",
          reason: "already reviewed or storage unavailable",
        });
        continue;
      }
      let status: Outcome = "skipped";
      const now = clock();
      if (within(now) && now - target.at < 300000) {
        try {
          status = (await send(target, action, duration)) ? "confirmed" : "uncertain";
        } catch {
          status = "uncertain";
        }
      }
      await cases.record(target, key, action, status, revision);
      outcomes.push({
        user: target.user,
        status,
        reason: status === "skipped" ? "expired" : status,
      });
    }
    return outcomes;
  })();
}
