// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { ScriptJson, FrozenJson } from "../generated/guest.js";
/** Type-only contracts for a script step in a Live workflow. */
export type {
  ScriptContext as GuestContext,
  ScriptResult as GuestResult,
  ScriptJson as GuestJson,
  FrozenJson as ReadonlyGuestJson,
  DeveloperConnectionOperationId,
  DeveloperOperationInputs as OperationInputs,
  DeveloperOperationOutputs as OperationOutputs,
} from "../generated/guest.js";

// Stop recursion at arbitrary JSON leaves such as custom event data.
export type ImmutableGuestValue<T> = [ScriptJson] extends [T]
  ? FrozenJson | Extract<T, undefined>
  : T extends object
    ? { readonly [K in keyof T]: ImmutableGuestValue<T[K]> }
    : T;
