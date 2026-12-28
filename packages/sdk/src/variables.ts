// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperEvent, VariableMutation } from "./contracts/developer-types.js";
export type { VariableMutation } from "./contracts/developer-types.js";
/** Create a variable update. Pass `expected` to require a matching value or a missing key. */
export function variableMutation(
  scope: string,
  key: string,
  change: VariableMutation["change"],
  expected?: VariableMutation["expected"],
): VariableMutation {
  return {
    scope,
    key,
    change,
    expected,
    requestId: crypto.randomUUID(),
    expiresAt: Date.now() + 60000,
  };
}
export type VariableChange = Extract<DeveloperEvent, { type: "variable.changed" }>;

/** Same metadata-only notification Live sends for a temporary variable. */
export function temporaryVariableEvent(
  key: string,
  options: {
    scope?: string;
    id?: string;
    occurredAt?: number;
    previousExists?: boolean;
    currentExists?: boolean;
    feed?: string;
  } = {},
): VariableChange {
  const {
    scope = "temporary:global",
    id = crypto.randomUUID(),
    occurredAt = Date.now(),
    previousExists = false,
    currentExists = true,
    feed,
  } = options;
  if (
    !/^temporary:(global|viewer:(twitch|youtube|kick|joysticktv):[^:]{1,200})$/.test(scope) ||
    !/^[a-z0-9_]{1,60}$/.test(key)
  )
    throw new Error("Use a valid temporary scope and variable key");
  return {
    version: 1,
    id,
    type: "variable.changed",
    occurredAt,
    data: { scope, key, previousExists, currentExists, values: null, ...(feed ? { feed } : {}) },
  };
}
