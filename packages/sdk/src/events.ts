// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperEvent, DeveloperEventType } from "./contracts/developer-types.js";
export {
  developerAutomationEventCatalog,
  developerAutomationEventIds,
  type DeveloperAutomationEventData,
  type DeveloperAutomationEventGrant,
  type DeveloperAutomationEventId,
  type DeveloperEvent,
  type DeveloperEventPayloads,
  type DeveloperEventResource,
  type DeveloperEventType,
  type StreamSnapshot,
  type CatalogCommand,
  type CatalogAction,
  type CatalogSnapshot,
} from "./contracts/developer-types.js";
/** The requested cursor is outside the available event history. */
export class EventReplayGapError extends Error {
  constructor(
    readonly cursor: string,
    readonly reason: "epoch" | "expired",
  ) {
    super(
      `Event replay gap (${reason}). To skip the missing events, resubscribe from cursor ${cursor}.`,
    );
    this.name = "EventReplayGapError";
  }
}
/** Delivery stopped. The cursor identifies the last position confirmed by the server, if available. */
export class EventStreamError extends Error {
  constructor(
    message: string,
    readonly cursor: string | undefined,
  ) {
    super(message);
    this.name = "EventStreamError";
  }
}
type EventsByType = { [E in DeveloperEvent as E["type"]]: E };
export type EventDelivery<K extends DeveloperEventType = DeveloperEventType> = {
  readonly event: EventsByType[K];
  cursor: string;
  /** Acknowledge each event in delivery order after processing it. */
  ack(): Promise<void>;
};
export type EventSubscription<K extends DeveloperEventType = DeveloperEventType> =
  AsyncIterableIterator<EventDelivery<K>> & {
    /** Last cursor confirmed by the server. Save it to resume delivery. */
    readonly cursor: string | undefined;
    /** Stop delivery and wait until Live confirms removal or the owning connection closes. */
    close(): Promise<void>;
  };
