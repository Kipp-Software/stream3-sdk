// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type {
  DeveloperEvent,
  DeveloperEventType,
  DeveloperEventFrame,
  DeveloperMethods,
  DeveloperMethod,
} from "./contracts/developer-types.js";
import {
  EventStreamError,
  EventReplayGapError,
  type EventDelivery,
  type EventSubscription,
} from "./events.js";
type Request = <K extends DeveloperMethod>(
  method: K,
  input: DeveloperMethods[K]["input"],
) => Promise<DeveloperMethods[K]["output"]>;
/** Buffer incoming events and advance the cursor when the server confirms an acknowledgement. */
export function eventSubscription<K extends DeveloperEventType>(
  id: string,
  types: readonly K[],
  request: Request,
  unsubscribe: () => Promise<void>,
  remove: () => void,
  signal?: AbortSignal,
  onCheckpoint?: (cursor: string) => void,
) {
  // Snapshot the filter before sending so editing a caller-owned array cannot broaden it.
  const requested = new Set<DeveloperEventType>(types);
  const matches = (event: DeveloperEvent): event is EventDelivery<K>["event"] =>
    requested.has(event.type);
  const queue: { delivery: EventDelivery<K>; bytes: number }[] = [];
  const unacked: string[] = [];
  // Live can refill a released slot in the same WebSocket turn as the ACK response.
  // Keep that one cursor until confirmation, separately from the 64 delivery slots.
  let confirming = false;
  let pendingCheckpoint: string | undefined;
  let bytes = 0,
    cursor: string | undefined,
    closed = false,
    failure: Error | undefined;
  let waiter:
    | {
        resolve: (value: IteratorResult<EventDelivery<K>>) => void;
        reject: (error: Error) => void;
      }
    | undefined;
  let cleanup = Promise.resolve();
  const finish = (error?: Error, releaseOnHost = false) => {
    if (closed) return cleanup;
    closed = true;
    failure = error;
    queue.length = 0;
    bytes = 0;
    unacked.length = 0;
    signal?.removeEventListener("abort", abort);
    if (error) waiter?.reject(error);
    else waiter?.resolve({ done: true, value: undefined });
    waiter = undefined;
    if (releaseOnHost) cleanup = unsubscribe().finally(remove);
    else remove();
    return cleanup;
  };
  function checkpoint(value: string) {
    cursor = value;
    try {
      void Promise.resolve(onCheckpoint?.(value)).catch(() =>
        finish(new EventStreamError("Checkpoint handler failed", cursor), true),
      );
    } catch {
      void finish(new EventStreamError("Checkpoint handler failed", cursor), true);
    }
  }
  const close = () => finish(undefined, true);
  const abort = () => {
    void close();
  };
  const subscription: EventSubscription<K> = {
    get cursor() {
      return cursor;
    },
    [Symbol.asyncIterator]() {
      return this;
    },
    next: async () => {
      if (failure) throw failure;
      const next = queue.shift();
      if (next) {
        bytes -= next.bytes;
        return { done: false, value: next.delivery };
      }
      if (closed) return { done: true, value: undefined };
      if (waiter) throw new Error("Use one iterator consumer per subscription");
      return new Promise((resolve, reject) => {
        waiter = { resolve, reject };
      });
    },
    return: async () => {
      await close();
      return { done: true, value: undefined };
    },
    close,
  };
  return {
    subscription,
    start: (value: DeveloperMethods["events.subscribe"]["output"]) => {
      if (failure) throw failure;
      if (value.gap) {
        const error = new EventReplayGapError(value.cursor, value.gap);
        finish(error);
        throw error;
      }
      cursor = value.cursor;
      signal?.throwIfAborted();
      signal?.addEventListener("abort", abort, { once: true });
    },
    fail: (error: Error) => finish(new EventStreamError(error.message, cursor)),
    receive: (frame: DeveloperEventFrame) => {
      if (closed) return;
      if (frame.type === "checkpoint") {
        if (!unacked.length) checkpoint(frame.cursor);
        else if (confirming && unacked.length === 1) pendingCheckpoint = frame.cursor;
        return;
      }
      if (frame.type === "gap") {
        finish(new EventReplayGapError(frame.cursor, frame.reason));
        return;
      }
      if (!matches(frame.event)) {
        void finish(
          new EventStreamError("Unexpected event type for this subscription", cursor),
          true,
        );
        return;
      }
      const size = new TextEncoder().encode(JSON.stringify(frame)).byteLength;
      if (unacked.length - Number(confirming) >= 64 || bytes + size > 1048576) {
        void finish(new EventStreamError("SDK event buffer exceeded", cursor), true);
        return;
      }
      unacked.push(frame.cursor);
      let acknowledgement: Promise<void> | undefined;
      const delivery: EventDelivery<K> = {
        event: frame.event,
        cursor: frame.cursor,
        ack: () =>
          (acknowledgement ??= (async () => {
            if (closed) throw failure ?? new Error("Subscription closed");
            if (unacked[0] !== frame.cursor)
              throw new Error("Acknowledge events in delivery order");
            confirming = true;
            try {
              const reply = await request("events.ack", {
                subscriptionId: id,
                cursor: frame.cursor,
              });
              if (closed) throw failure ?? new Error("Subscription closed");
              if (reply.ok !== true)
                throw new EventStreamError("Invalid event acknowledgement", cursor);
              unacked.shift();
              checkpoint(pendingCheckpoint ?? frame.cursor);
              pendingCheckpoint = undefined;
            } finally {
              confirming = false;
              if (!closed && unacked.length > 64)
                void finish(
                  new EventStreamError(
                    "Event acknowledgement failed after delivery resumed",
                    cursor,
                  ),
                  true,
                );
            }
          })().catch((error) => {
            acknowledgement = undefined;
            throw error;
          })),
      };
      if (waiter) {
        const current = waiter;
        waiter = undefined;
        current.resolve({ done: false, value: delivery });
      } else {
        queue.push({ delivery, bytes: size });
        bytes += size;
      }
    },
  };
}
