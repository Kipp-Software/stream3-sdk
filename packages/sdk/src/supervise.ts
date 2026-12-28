// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { setTimeout as delay } from "node:timers/promises";
import type { CompanionStatus } from "./contracts/developer-types.js";

export type SupervisionOptions = {
  /** Stop this service without closing other work on the client. */
  signal?: AbortSignal;
  /** Check the pairing at this interval after each successful check. Default 5 seconds. */
  intervalMs?: number;
};
export type CompanionService<T> = (signal: AbortSignal, initial: CompanionStatus) => Promise<T>;

/** A failed heartbeat closes the service's scope. Await its cleanup before returning. */
export async function supervise<T>(
  lifetime: AbortSignal,
  check: (signal: AbortSignal) => Promise<CompanionStatus>,
  serve: CompanionService<T>,
  { signal: caller, intervalMs = 5000 }: SupervisionOptions = {},
): Promise<T> {
  if (!Number.isInteger(intervalMs) || intervalMs < 1000 || intervalMs > 60000)
    throw new RangeError("Choose a companion check interval from 1 to 60 seconds");
  const scope = new AbortController();
  const signal = AbortSignal.any([lifetime, scope.signal, ...(caller ? [caller] : [])]);
  signal.throwIfAborted();
  async function heartbeat() {
    const status = await check(signal);
    const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
    if (
      !status ||
      ![
        status.backlog,
        status.headAttempt,
        status.acknowledged,
        status.expired,
        status.exhausted,
      ].every(count) ||
      ![status.lastSeenAt, status.testRequestedAt, status.testPassedAt, status.headExpiresAt].every(
        (t) => t === null || count(t),
      )
    )
      throw new Error("Invalid companion status response");
    return status;
  }
  const initial = await heartbeat();
  signal.throwIfAborted();
  async function monitor() {
    try {
      while (!signal.aborted) {
        await delay(intervalMs, undefined, { signal });
        await heartbeat();
      }
    } catch (error) {
      if (!signal.aborted) scope.abort(error);
    }
  }
  const watcher = monitor();
  try {
    const value = await serve(signal, initial);
    signal.throwIfAborted();
    return value;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    scope.abort();
    await watcher;
  }
}
