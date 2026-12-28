// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Persist this entire snapshot together. A full queue never discards accepted work. */
export type Journal<T> = {
  sequence: number;
  entries: { id: string; sequence: number; payload: T }[];
  recent: string[];
};
export function enqueue<T>(prior: Journal<T> | null, id: string, payload: T, capacity = 32) {
  if (!id || id.length > 256 || !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 256)
    throw Error("Use a stable event ID and capacity of 1 to 256");
  const state = prior ?? { sequence: 0, entries: [], recent: [] };
  if (state.recent.includes(id) || state.entries.some((e) => e.id === id))
    return { status: "duplicate" as const, state };
  if (state.entries.length >= capacity) return { status: "full" as const, state };
  const sequence = state.sequence + 1;
  if (!Number.isSafeInteger(sequence)) throw Error("Journal sequence exhausted");
  return {
    status: "accepted" as const,
    state: {
      sequence,
      entries: [...state.entries, { id, sequence, payload }],
      recent: [...state.recent, id].slice(-capacity * 2),
    },
  };
}
export function acknowledge<T>(state: Journal<T>, id: string) {
  if (state.entries[0]?.id !== id) throw Error("Only acknowledge the current delivery");
  return { ...state, entries: state.entries.slice(1) };
}
