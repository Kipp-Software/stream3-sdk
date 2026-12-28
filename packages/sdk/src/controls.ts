// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { WaitOptions } from "./client.js";
import type { CatalogAction } from "./contracts/developer-types.js";
import {
  operationSubmission,
  type TypedOperationSubmission,
  type DeveloperOperationInput,
  type DeveloperOperationOutput,
} from "./operations.js";

export type RuntimeControl =
  `core-control.${"step-get" | "step-state" | "step-weight" | "action-get" | "action-state" | "group-get" | "group-state" | "command-group-get" | "command-group-state"}`;
type Execute = <K extends RuntimeControl>(
  submission: TypedOperationSubmission<K>,
  options?: WaitOptions,
) => Promise<DeveloperOperationOutput<K>>;
type State = DeveloperOperationInput<"core-control.step-state">["state"];
type Action = { actionId: string; revision: number };
type Step = Action & { stepId: string };
type Group = { group: string; selection: string; kind: "actions" | "commands" };
const observed = ({ actionId, revision }: Action) => ({ actionId, expectedRevision: revision });
const selected = (step: Step) => ({ ...observed(step), stepId: step.stepId });

/** Edit only what the caller reviewed. Reads and writes return targets suitable for the next edit. */
export function runtimeControls(execute: Execute) {
  return {
    selectStep(action: CatalogAction, stepId: string) {
      const step = action.steps.find((item) => item.id === stepId);
      if (!step) throw new Error("Select a step from the observed action");
      return {
        actionId: action.id,
        stepId: step.id,
        revision: action.controlRevision,
        kind: step.type,
        enabled: step.enabled,
        weight: step.weight,
      };
    },
    action: async (actionId: string, options?: WaitOptions) => ({
      actionId,
      ...(await execute(operationSubmission("core-control.action-get", { actionId }), options)),
    }),
    step: async (actionId: string, stepId: string, options?: WaitOptions) => ({
      actionId,
      ...(await execute(
        operationSubmission("core-control.step-get", { actionId, stepId }),
        options,
      )),
    }),
    group: async (group: string, options?: WaitOptions) => ({
      group,
      kind: "actions" as const,
      ...(await execute(operationSubmission("core-control.group-get", { group }), options)),
    }),
    commandGroup: async (group: string, options?: WaitOptions) => ({
      group,
      kind: "commands" as const,
      ...(await execute(operationSubmission("core-control.command-group-get", { group }), options)),
    }),
    setGroupState: async (
      { kind, group, selection }: Group,
      state: State,
      options?: WaitOptions,
    ) => {
      const input = { group, expectedSelection: selection, state };
      const result =
        kind === "commands"
          ? await execute(operationSubmission("core-control.command-group-state", input), options)
          : await execute(operationSubmission("core-control.group-state", input), options);
      return { kind, group, ...result };
    },
    setActionState: async (target: Action, state: State, options?: WaitOptions) => ({
      actionId: target.actionId,
      ...(await execute(
        operationSubmission("core-control.action-state", { ...observed(target), state }),
        options,
      )),
    }),
    setStepState: async (target: Step, state: State, options?: WaitOptions) => ({
      actionId: target.actionId,
      stepId: target.stepId,
      ...(await execute(
        operationSubmission("core-control.step-state", { ...selected(target), state }),
        options,
      )),
    }),
    setWeight: async (target: Step, weight: number, options?: WaitOptions) => ({
      actionId: target.actionId,
      stepId: target.stepId,
      ...(await execute(
        operationSubmission("core-control.step-weight", { ...selected(target), weight }),
        options,
      )),
    }),
  };
}
