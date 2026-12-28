// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { ActionSubmission, DeveloperMethods, JsonValue } from "./contracts/developer-types.js";
export type { ActionSubmission } from "./contracts/developer-types.js";
/**
 * Create an action request that expires in 60 seconds.
 * To recover after a restart, save the submission before sending it.
 */
export function actionSubmission(
  actionId: string,
  arguments_: ActionSubmission["arguments"] = {},
): ActionSubmission {
  return {
    actionId,
    arguments: arguments_,
    requestId: crypto.randomUUID(),
    expiresAt: Date.now() + 60000,
  };
}
/** Create a cancellation request for a run. Completed effects remain in place. */
export function cancellationSubmission(runId: string): DeveloperMethods["runs.cancel"]["input"] {
  return {
    runId,
    requestId: crypto.randomUUID(),
    expiresAt: Date.now() + 60000,
  };
}
export type CompanionEvent = {
  adapter: string;
  event: string;
  id: string;
  fields: Record<string, JsonValue>;
};
/** Keep this submission unchanged for a receipt-safe retry. Payload fields are untrusted. */
export function companionEvent(actionId: string, packet: CompanionEvent): ActionSubmission {
  if (
    !/^[a-z][a-z0-9_-]{0,59}$/.test(packet.adapter) ||
    !/^[a-z][a-z0-9._-]{0,79}$/.test(packet.event) ||
    !packet.id.trim() ||
    packet.id.length > 100
  )
    throw new Error("Choose an adapter, event and stable external ID");
  return actionSubmission(actionId, {
    customEvent: {
      adapter: packet.adapter,
      event: packet.event,
      id: packet.id,
      fields: structuredClone(packet.fields),
    },
  });
}
