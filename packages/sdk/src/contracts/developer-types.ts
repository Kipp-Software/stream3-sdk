// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperAutomationEventData } from "./developer-event-types.js";
export type {
  DeveloperEventPayloads,
  DeveloperAutomationEventData,
} from "./developer-event-types.js";
import type { DeveloperAutomationEventGrant } from "./developer-event-catalog.js";
export {
  developerAutomationEventCatalog,
  developerAutomationEventIds,
  type DeveloperAutomationEventGrant,
  type DeveloperAutomationEventId,
  type DeveloperEventResource,
} from "./developer-event-catalog.js";
import type { DeveloperOperationDescriptor } from "./developer-operation-types.js";
/** Portable public v1 wire types. No internal protocol or runtime dependency. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
export type DeveloperAction = {
  id: string;
  name: string;
  enabled: boolean;
  /** Stable manifest identity for an installed plugin, separate from the deployed action ID. */
  appId?: string;
  key?: string;
  argumentSchema?: Readonly<
    Record<
      string,
      {
        type: "string" | "number" | "boolean" | "json";
        required?: boolean;
        default?: JsonValue;
      }
    >
  >;
};
export type ActionSubmission = {
  actionId: string;
  arguments: Record<string, JsonValue>;
  requestId: string;
  expiresAt: number;
};
import type { DeveloperOperationId } from "./developer-operation-ids.js";
export {
  developerOperationIds,
  type DeveloperOperationId,
} from "./developer-operation-ids.js";
/** Connection-bound permissions never authorize an implicit primary or every connection. */
export const developerOperationUsesConnection = (id: DeveloperOperationId) =>
  id.startsWith("obs.") || id.startsWith("obs-read.") || id === "discord.send";
export type DeveloperAccess = {
  events?: readonly DeveloperAutomationEventGrant[];
  variables: readonly {
    scope: string;
    keyPrefix: string;
    read: boolean;
    write: boolean;
  }[];
  operations: readonly {
    id: DeveloperOperationId;
    connectionId?: string;
    /** Optional exact input matches; omitted authorizes all inputs for this operation. */
    inputs?: Readonly<Record<string, JsonValue>>;
  }[];
};
export type OperationSubmission = {
  operation: DeveloperOperationId;
  input: Record<string, JsonValue>;
  connectionId?: string;
  requestId: string;
  expiresAt: number;
};
export type VariableMutation = {
  scope: string;
  key: string;
  change:
    | { type: "set"; value: JsonValue }
    | { type: "delete" }
    | { type: "increment"; value: number };
  expected?: { exists: false } | { exists: true; value: JsonValue };
  requestId: string;
  expiresAt: number;
};
export type CompanionFeed = {
  name: string;
  scope: "global" | "temporary:global";
  key: string;
  actionIds: readonly string[];
  read?: boolean;
  observe?: boolean;
  delivery?: { ttlSeconds: number };
};
export type CompanionStatus = {
  lastSeenAt: number | null;
  testRequestedAt: number | null;
  testPassedAt: number | null;
  backlog: number;
  headAttempt: number;
  headExpiresAt: number | null;
  acknowledged: number;
  expired: number;
  exhausted: number;
};
export type CompanionCommand = {
  id: string;
  feed: string;
  value: JsonValue;
  createdAt: number;
  expiresAt: number;
  attempt: number;
  lease: string;
  leaseUntil: number;
};
export type StreamSnapshot = {
  provider: "twitch" | "youtube" | "kick";
  accountId: string;
  state: "live" | "offline" | "unknown";
  visibility: "public" | "private" | "unlisted" | null;
  sessionId: string | null;
  observedAt: number | null;
  audience: { count: number; observedAt: number } | null;
  activeChat: {
    count: number;
    observedAt: number;
    withinMinutes: number | null;
  } | null;
};
export type CatalogCommand = {
  id: string;
  index: number;
  provider: string;
  names: string[];
  enabled: boolean;
};
export type CatalogAction = {
  id: string;
  name: string;
  enabled: boolean;
  revision: number;
  /** Version to send with targeted control writes. Includes runtime overrides. */
  controlRevision: number;
  steps: {
    id: string;
    index: number;
    type: string;
    enabled: boolean;
    weight: number | null;
  }[];
  triggers: { id: string; index: number; type: string; enabled: boolean }[];
  commands: CatalogCommand[];
  /** Exact-name listeners, restricted to discoverable actions and granted event names. */
  customListeners: {
    triggerId: string;
    name: string;
    fields: Record<
      string,
      "string" | "number" | "boolean" | "null" | "list" | "object"
    >;
    enabled: boolean;
  }[];
  /** Only explicitly shared fields of approved named emitters. Never sample values. */
  customEvents: {
    name: string;
    fields: {
      name: string;
      type:
        | "string"
        | "number"
        | "boolean"
        | "null"
        | "scalar"
        | "list"
        | "object";
    }[];
  }[];
};
export type CatalogSnapshot = {
  cursor: string;
  revision: number;
  actions: CatalogAction[];
};
export type DeveloperMethods = {
  "catalog.snapshot": {
    input: { page?: { offset: number; revision: number } };
    output: CatalogSnapshot & { nextOffset: number | null };
  };
  "connections.snapshot": {
    input: Record<string, never>;
    output: {
      cursor: string;
      connections: {
        id: string;
        provider: string;
        status:
          | "disabled"
          | "connecting"
          | "connected"
          | "disconnected"
          | "degraded"
          | "auth-required";
      }[];
    };
  };
  "streams.snapshot": {
    input: Record<string, never>;
    output: { cursor: string; streams: StreamSnapshot[] };
  };
  "companion.status": {
    input: Record<string, never>;
    output: CompanionStatus;
  };
  "companion.next": {
    input: Record<string, never>;
    output: { command: CompanionCommand | null };
  };
  "companion.ack": {
    input: { id: string; lease: string };
    output: { ok: true };
  };
  "variables.readVersion": {
    input: { scope: string; key: string; eventId: string };
    output: { matched: true; value: JsonValue } | { matched: false };
  };
  "variables.list": {
    input: { scope: string };
    output: { values: Record<string, JsonValue> };
  };
  "variables.get": {
    input: { scope: string; key: string };
    output: { exists: boolean; value: JsonValue };
  };
  "variables.mutate": {
    input: VariableMutation;
    output: DeveloperMethods["actions.run"]["output"];
  };
  "operations.describe": {
    input: { operation: DeveloperOperationId };
    output: DeveloperOperationDescriptor;
  };
  "operations.list": {
    input: Record<string, never>;
    output: { operations: DeveloperAccess["operations"] };
  };
  "operations.invoke": {
    input: OperationSubmission;
    output: DeveloperMethods["actions.run"]["output"];
  };

  "events.subscribe": {
    input: {
      subscriptionId: string;
      types: readonly DeveloperEventType[];
      cursor?: string;
    };
    output: {
      subscriptionId: string;
      cursor: string;
      gap: "expired" | "epoch" | null;
    };
  };
  "events.ack": {
    input: { subscriptionId: string; cursor: string };
    output: { ok: true };
  };
  "events.unsubscribe": {
    input: { subscriptionId: string };
    output: { ok: true };
  };
  "system.capabilities": {
    input: Record<string, never>;
    output: {
      version: 1;
      hostVersion: string;
      methods: string[];
      actionIds: string[];
      events: DeveloperEventGrants;
      access: DeveloperAccess;
      companion?: { installationId: string; feeds: readonly CompanionFeed[] };
      transport: "http" | "websocket" | "udp";
    };
  };
  "actions.list": {
    input: Record<string, never>;
    output: { actions: DeveloperAction[] };
  };
  "actions.run": {
    input: ActionSubmission;
    output: { requestId: string; runId: string | null; acceptedAt: number };
  };
  "requests.get": {
    input: { requestId: string };
    output: DeveloperMethods["actions.run"]["output"];
  };
  "runs.cancel": {
    input: { runId: string; requestId: string; expiresAt: number };
    output: DeveloperMethods["actions.run"]["output"];
  };
  "runs.get": {
    input: { runId: string };
    output: {
      runId: string;
      operation: DeveloperOperationId | null;
      status:
        | "queued"
        | "running"
        | "waiting"
        | "completed"
        | "cancelled"
        | "failed"
        | "interrupted";
      error: string | null;
      result: Record<string, JsonValue> | null;
    };
  };
};
export type DeveloperMethod = keyof DeveloperMethods;
export type DeveloperRequest = {
  [K in DeveloperMethod]: {
    version: 1;
    id: string;
    method: K;
    input: DeveloperMethods[K]["input"];
  };
}[DeveloperMethod];
/** Stable failure categories for recovery without parsing messages */
export type DeveloperErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "permission_denied"
  | "not_found"
  | "conflict"
  | "request_conflict"
  | "variable_conflict"
  | "submission_expired"
  | "capacity_exceeded"
  | "payload_too_large"
  | "unavailable"
  | "internal_error";
export type DeveloperError = {
  code: DeveloperErrorCode;
  status: number;
  message: string;
};
export type DeveloperResponse =
  | {
      version: 1;
      id: string;
      result: DeveloperMethods[DeveloperMethod]["output"];
    }
  | { version: 1; id: string; error: DeveloperError };

export type DeveloperEventType =
  | "catalog.changed"
  | "schedule.fired"
  | "step.lifecycle"
  | "action.lifecycle"
  | "variable.changed"
  | "automation.event";
export type DeveloperEventGrants = {
  scheduleActionIds?: readonly string[];
  stepActionIds?: readonly string[];
  catalogIds?: readonly string[];
  actionIds: readonly string[];
  variables: readonly { scope: string; keyPrefix: string }[];
  automation?: readonly DeveloperAutomationEventGrant[];
};
export type DeveloperEvent = {
  id: string;
  version: 1;
  occurredAt: number;
} & (
  | {
      type: "automation.event";
      data: DeveloperAutomationEventData;
    }
  | {
      type: "catalog.changed";
      data: {
        actionId: string;
        revision: number;
        change: "created" | "updated" | "deleted";
        commands: { id: string; change: "created" | "updated" | "deleted" }[];
      };
    }
  | {
      type: "schedule.fired";
      data: {
        actionId: string;
        revision: number;
        triggerId: string;
        kind: "cron" | "timer";
        /** Unix milliseconds, including the original instant for recovered cron minutes. */
        scheduledAt: number;
        runId: string | null;
      };
    }
  | {
      type: "step.lifecycle";
      data: {
        actionId: string;
        runId: string;
        revision: number;
        stepId: string;
        /** Execution index distinguishes repeated occurrences of a step in a loop. */
        index: number;
        status:
          | "running"
          | "waiting"
          | "complete"
          | "failed"
          | "skipped"
          | "unknown"
          | "cancelled";
      };
    }
  | {
      type: "action.lifecycle";
      data: {
        actionId: string;
        runId: string;
        revision: number;
        status: DeveloperMethods["runs.get"]["output"]["status"];
        origin: {
          triggerId?: string;
          type: "manual" | "event" | "chat" | "timer";
          source: string;
          event: string;
        };
        previousStatus: DeveloperMethods["runs.get"]["output"]["status"] | null;
      };
    }
  | {
      type: "variable.changed";
      data: {
        scope: string;
        key: string;
        previousExists: boolean;
        currentExists: boolean;
        /** Present on approved companion deliveries only. */
        feed?: string;
        values: { previous: JsonValue; current: JsonValue } | null;
      };
    }
);
export type DeveloperEventFrame =
  | { version: 1; type: "checkpoint"; subscriptionId: string; cursor: string }
  | {
      version: 1;
      type: "event";
      subscriptionId: string;
      cursor: string;
      event: DeveloperEvent;
    }
  | {
      version: 1;
      type: "gap";
      subscriptionId: string;
      cursor: string;
      reason: "expired" | "epoch";
    };

export type DeveloperEventPage = {
  cursor: string;
  gap: "expired" | "epoch" | null;
  events: { cursor: string; event: DeveloperEvent }[];
};
