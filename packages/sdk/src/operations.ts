// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { developerOperationFields } from "./contracts/developer-operation-fields.js";
import {
  developerOperationUsesConnection,
  type DeveloperMethods,
  type JsonValue,
  type OperationSubmission,
} from "./contracts/developer-types.js";
export {
  developerOperationIds,
  developerOperationUsesConnection,
  type DeveloperOperationId,
  type OperationSubmission,
} from "./contracts/developer-types.js";
import type { DeveloperOperationId } from "./contracts/developer-operation-ids.js";
import type {
  DeveloperOperationInput,
  DeveloperConnectionOperationId,
  DeveloperOperationOutput,
} from "./contracts/developer-operation-types.js";
export type {
  DeveloperOperationInputs,
  DeveloperConnectionOperationId,
  DeveloperOperationOutputs,
  DeveloperOperationInput,
  DeveloperOperationOutput,
  DeveloperOperationDescriptor,
} from "./contracts/developer-operation-types.js";
export type TypedOperationSubmission<K extends DeveloperOperationId = DeveloperOperationId> = {
  [P in K]: Omit<OperationSubmission, "operation" | "input" | "connectionId"> & {
    operation: P;
    input: DeveloperOperationInput<P>;
  } & (P extends DeveloperConnectionOperationId
      ? { connectionId: string }
      : { connectionId?: never });
}[K];
export type OperationReceipt<K extends DeveloperOperationId> =
  DeveloperMethods["operations.invoke"]["output"] & { operation: K };
export type OperationRun<K extends DeveloperOperationId> =
  | (Omit<DeveloperMethods["runs.get"]["output"], "status" | "result"> & {
      status: "completed";
      result: DeveloperOperationOutput<K>;
    })
  | (Omit<DeveloperMethods["runs.get"]["output"], "status"> & {
      status: Exclude<DeveloperMethods["runs.get"]["output"]["status"], "completed">;
    });
/** One complete, correlated tuple for each operation. Narrow a dynamic ID before supplying its inputs. */
export type OperationArguments<K extends DeveloperOperationId = DeveloperOperationId> = {
  [P in K]: P extends DeveloperConnectionOperationId
    ? [operation: P, input: DeveloperOperationInput<P>, connectionId: string]
    : {} extends DeveloperOperationInput<P>
      ? [operation: P, input?: DeveloperOperationInput<P>]
      : [operation: P, input: DeveloperOperationInput<P>];
}[K];
/** Fail before transport when a prebuilt object has misspelled or misplaced keys. */
export function validateOperationFields(operation: DeveloperOperationId, input: object) {
  if (!Object.hasOwn(developerOperationFields, operation))
    throw Error("Unknown operation " + operation);
  const allowed: readonly string[] = developerOperationFields[operation];
  for (const name of Object.keys(input)) {
    if (!allowed.includes(name))
      throw Error("Invalid operation input for " + operation + " at " + name + ". Unknown field.");
  }
}
// Preserve inference of correlated argument tuples. Check keys after inferring
// the caller's actual object so a variable is held to the same rule as a literal.
type Keys<T> = T extends unknown ? keyof T : never;
type CheckFields<A> = A extends [infer Id extends DeveloperOperationId, infer Input, ...unknown[]]
  ? { 1: Record<Exclude<Keys<Input>, Keys<DeveloperOperationInput<Id>>>, never> }
  : unknown;
/** Create an operation request. Pass a connection ID for connection-specific operations. */
export function operationSubmission<
  const K extends DeveloperOperationId,
  const A extends OperationArguments<K> = OperationArguments<K>,
>(...args: A & CheckFields<NoInfer<A>>): TypedOperationSubmission<A[0]>;
export function operationSubmission(
  operation: DeveloperOperationId,
  input: Record<string, JsonValue> = {},
  connectionId?: string,
): OperationSubmission {
  validateOperationFields(operation, input);
  if (developerOperationUsesConnection(operation)) {
    if (!connectionId?.trim() || connectionId === "all")
      throw Error("Choose one connection for " + operation);
  } else if (connectionId !== undefined) throw Error(operation + " does not use a connection");
  return {
    operation,
    input,
    connectionId,
    requestId: crypto.randomUUID(),
    expiresAt: Date.now() + 60000,
  };
}
