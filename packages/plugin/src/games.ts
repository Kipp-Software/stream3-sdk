// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Sample without replacement. Supply host randomness or a deterministic fixture. */
export function draw<T>(pool: readonly T[], count: number, random: () => number) {
  if (pool.length > 10000 || count < 0 || count > pool.length || !Number.isSafeInteger(count))
    throw Error("Choose a valid draw size from up to 10000 entries");
  const copy = pool.slice();
  for (let i = 0; i < count; i++) {
    const n = random();
    if (!(n >= 0 && n < 1)) throw Error("Expected a random fraction in [0,1)");
    const j = i + Math.floor(n * (copy.length - i));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return { drawn: copy.slice(0, count), remaining: copy.slice(count) };
}
