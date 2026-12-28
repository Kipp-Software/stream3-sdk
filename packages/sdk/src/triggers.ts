// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { WaitOptions } from "./client.js";
import {
  operationSubmission,
  type TypedOperationSubmission,
  type DeveloperOperationInput,
  type DeveloperOperationOutput,
} from "./operations.js";

export type TriggerControl =
  | "core-control.command-get"
  | "core-control.command-state"
  | "core-control.timer-get"
  | "core-control.timer-state"
  | "core-control.timer-interval";

type Execute = <K extends TriggerControl>(
  submission: TypedOperationSubmission<K>,
  options?: WaitOptions,
) => Promise<DeveloperOperationOutput<K>>;
type Target = DeveloperOperationInput<"core-control.command-get">;
type Observed = Target & { revision: number };
type State = DeveloperOperationInput<"core-control.command-state">["state"];
const select = ({ actionId, triggerId }: Target) => ({ actionId, triggerId });
const observed = (target: Observed) => ({ ...select(target), expectedRevision: target.revision });

/** Read a trigger and pass the observed state directly to an edit. A concurrent
 * publication or control edit fails the write. Never retry it implicitly. */
export function triggerControls(execute: Execute) {
  return {
    command: (target: Target, options?: WaitOptions) =>
      execute(operationSubmission("core-control.command-get", select(target)), options),
    timer: async (target: Target, options?: WaitOptions) => ({
      actionId: target.actionId,
      ...(await execute(operationSubmission("core-control.timer-get", select(target)), options)),
    }),
    setCommandState: async (target: Observed, state: State, options?: WaitOptions) => ({
      actionId: target.actionId,
      ...(await execute(
        operationSubmission("core-control.command-state", { ...observed(target), state }),
        options,
      )),
    }),
    setTimerState: async (target: Observed, state: State, options?: WaitOptions) => ({
      actionId: target.actionId,
      ...(await execute(
        operationSubmission("core-control.timer-state", { ...observed(target), state }),
        options,
      )),
    }),
    setInterval: async (target: Observed, seconds: number, options?: WaitOptions) => ({
      actionId: target.actionId,
      ...(await execute(
        operationSubmission("core-control.timer-interval", { ...observed(target), seconds }),
        options,
      )),
    }),
  };
}
