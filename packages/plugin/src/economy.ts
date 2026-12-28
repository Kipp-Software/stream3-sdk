// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Proportional whole points. Assign residual units to eligible entries in stable order. */
export function apportion(pot: number, weights: readonly number[]) {
  if (
    !Number.isSafeInteger(pot) ||
    pot < 0 ||
    weights.length > 10000 ||
    weights.some((w) => !Number.isSafeInteger(w) || w < 0)
  )
    throw Error("Supply whole nonnegative points and up to 10000 weights");
  const total = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (!total && pot) throw Error("Refund a pot with no eligible recipients");
  const shares = weights.map((w) => (w ? Number((BigInt(pot) * BigInt(w)) / total) : 0));
  let remainder = pot - shares.reduce((s, w) => s + w, 0);
  for (let i = 0; i < shares.length && remainder; i++)
    if (weights[i]) {
      shares[i]++;
      remainder--;
    }
  return shares;
}
export function settlementId(round: string, viewer: string) {
  if (!round || round.includes(":") || !viewer || round.length + viewer.length > 127)
    throw Error("Choose a short, unique round and viewer");
  return round + ":" + viewer;
}
