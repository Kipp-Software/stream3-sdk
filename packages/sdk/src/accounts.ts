// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { WaitOptions } from "./client.js";
import {
  operationSubmission,
  type TypedOperationSubmission,
  type DeveloperOperationInput,
  type DeveloperOperationOutput,
} from "./operations.js";

type Actor = DeveloperOperationOutput<"platform.actor-get">;
type Intent<T> = T extends unknown
  ? Omit<T, "provider" | "actorId" | "accountId" | "channelId" | "role">
  : never;
type ActorIntent = Intent<DeveloperOperationInput<"platform.actor-control">>;

/** Build a pinned request. Submit it separately and reconcile an uncertain outcome before retrying. */
function actAs(actor: Actor, intent: ActorIntent) {
  const { accountId, actorId, provider, role, channelId } = actor;
  if (!actor.connected || !accountId || !actorId)
    throw Error("Connect the acting account and broadcaster.");
  const identity = { accountId, actorId, role };
  const operation = "platform.actor-control";
  if (intent.action === "whisper") {
    if (provider !== "twitch" || !actor.canWhisper)
      throw Error("Select a Twitch account with whisper permission.");
    return operationSubmission(operation, {
      ...identity,
      provider,
      action: intent.action,
      text: intent.text,
      userId: intent.userId,
    });
  }
  if (intent.action === "clear-chat") {
    if (provider !== "twitch" || !actor.canManageChat)
      throw Error("Select a Twitch account with chat moderation permission.");
    return operationSubmission(operation, { ...identity, provider, action: intent.action });
  }
  if (!actor.canModerate || !channelId)
    throw Error("The selected actor needs moderation permission and an active chat.");
  if (intent.action === "unban") {
    if (provider === "youtube") throw Error("YouTube unbans require the ban record ID.");
    return operationSubmission(operation, {
      ...identity,
      provider,
      action: intent.action,
      userId: intent.userId,
    });
  }
  const target =
    provider === "youtube" ? { ...identity, provider, channelId } : { ...identity, provider };
  return intent.action === "timeout"
    ? operationSubmission(operation, {
        ...target,
        action: intent.action,
        userId: intent.userId,
        duration: intent.duration,
      })
    : operationSubmission(operation, { ...target, action: intent.action, userId: intent.userId });
}

export type AccountRead =
  | "platform.actor-get"
  | "platform.viewer-resolve"
  | "platform.user-info-get"
  | "platform.twitch-roster-list"
  | "platform.reward-counter-get"
  | "platform.reward-viewers-list"
  | "platform.reward-list"
  | "platform.youtube-broadcasts-list"
  | "platform.power-up-list";
type Read = <K extends AccountRead>(
  submission: TypedOperationSubmission<K>,
  options?: WaitOptions,
) => Promise<DeveloperOperationOutput<K>>;

/** Fetch on demand. A break never submits a speculative next operation. */
export async function* pages<T, Key extends string | number>(
  initial: Key | undefined,
  load: (token: Key | undefined) => Promise<T>,
  next: (page: T) => Key | null,
  signal?: AbortSignal,
) {
  let token = initial;
  const seen = new Set<Key>();
  for (let index = 0; index < 10000; index++) {
    signal?.throwIfAborted();
    if (token !== undefined) {
      if (seen.has(token)) throw Error("The operation repeated a page. Restart the read.");
      seen.add(token);
    }
    const result = await load(token);
    const following = next(result);
    yield result;
    if (following === null) return;
    token = following;
  }
  throw Error("Operation exceeded 10,000 pages. Resume from the last page.");
}
export function accountReads(read: Read) {
  return {
    /** Observe the selected role, identity, channel and OAuth grants without exposing credentials. */
    actor: (selection: DeveloperOperationInput<"platform.actor-get">, options?: WaitOptions) =>
      read(operationSubmission("platform.actor-get", selection), options),
    actAs,
    /** Verify exactly one viewer on a pinned account. Use userIds with a selected viewer query or batch. */
    resolveViewer: (
      target: DeveloperOperationInput<"platform.viewer-resolve">,
      options?: WaitOptions,
    ) => read(operationSubmission("platform.viewer-resolve", target), options),
    /** Supply either a provider user ID or a login. */
    user: (target: DeveloperOperationInput<"platform.user-info-get">, options?: WaitOptions) =>
      read(operationSubmission("platform.user-info-get", target), options),
    /** Iterate one moderator or VIP page at a time. */
    roster: (
      query: DeveloperOperationInput<"platform.twitch-roster-list">,
      options?: WaitOptions,
    ) => {
      const { cursor, ...scope } = query;
      return pages(
        cursor,
        (token) =>
          read(
            operationSubmission("platform.twitch-roster-list", { ...scope, cursor: token }),
            options,
          ),
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    /** Read the local reward total and optionally one viewer’s count. */
    rewardCounter: (
      query: DeveloperOperationInput<"platform.reward-counter-get">,
      options?: WaitOptions,
    ) => read(operationSubmission("platform.reward-counter-get", query), options),
    /** Iterate bounded viewer pages for one local reward. Resetting counters invalidates outstanding cursors. */
    rewardViewers: (
      query: DeveloperOperationInput<"platform.reward-viewers-list">,
      options?: WaitOptions,
    ) => {
      const { cursor, ...scope } = query;
      return pages(
        cursor,
        (token) =>
          read(
            operationSubmission("platform.reward-viewers-list", { ...scope, cursor: token }),
            options,
          ),
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    /** Keep each account's permission and manageability metadata with the page. */
    rewards: (query: DeveloperOperationInput<"platform.reward-list">, options?: WaitOptions) => {
      const { cursor, ...scope } = query;
      return pages(
        cursor,
        (token) =>
          read(operationSubmission("platform.reward-list", { ...scope, cursor: token }), options),
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    /** Stop if the monitored selection changes between pages. */
    broadcasts: (
      query: DeveloperOperationInput<"platform.youtube-broadcasts-list">,
      options?: WaitOptions,
    ) => {
      const { cursor, ...scope } = query;
      let revision: number | undefined;
      return pages(
        cursor,
        async (token) => {
          const page = await read(
            operationSubmission("platform.youtube-broadcasts-list", { ...scope, cursor: token }),
            options,
          );
          if (revision !== undefined && revision !== page.revision)
            throw Error("Broadcast selection changed. Restart the read.");
          revision = page.revision;
          return page;
        },
        (page) => page.nextCursor,
        options?.signal,
      );
    },
    /** Read custom Bits power-ups, optionally limited to those the app manages. */
    powerUps: (query: DeveloperOperationInput<"platform.power-up-list">, options?: WaitOptions) => {
      const { offset, ...scope } = query;
      return pages(
        offset,
        (token) =>
          read(operationSubmission("platform.power-up-list", { ...scope, offset: token }), options),
        (page) => page.nextOffset,
        options?.signal,
      );
    },
  };
}
