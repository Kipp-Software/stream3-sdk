// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
export function deadline(start: number, durationMs: number) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(durationMs) ||
    durationMs < 0 ||
    !Number.isSafeInteger(start + durationMs)
  )
    throw Error("Supply an instant and nonnegative whole milliseconds");
  return start + durationMs;
}
export type Countdown =
  | { status: "running"; due: number }
  | { status: "paused"; remaining: number };
export function pause(timer: Countdown, now: number): Countdown {
  return timer.status === "paused"
    ? timer
    : { status: "paused", remaining: Math.max(0, timer.due - now) };
}
export function resume(timer: Countdown, now: number): Countdown {
  return timer.status === "running"
    ? timer
    : { status: "running", due: deadline(now, timer.remaining) };
}
export function due(timer: Countdown, now: number) {
  return timer.status === "running" && now >= timer.due;
}
