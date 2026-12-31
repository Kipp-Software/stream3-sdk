// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { ImmutableGuestValue, ReadonlyGuestJson } from "./guest.js";
import type {
  CommunityAppManifest,
  PluginChatMetadata,
  PluginObsEvents,
  PluginEventFields,
  PluginEventKey,
  PluginEventTrigger,
} from "../generated/compiler.mjs";
export type { PluginEventFields };
export type EventName = keyof PluginEventFields;
type Protocol = "obs:obs.protocol";
type ObsTarget = Pick<PluginEventTrigger, "obsConnectionId">;
type ProtocolOptions = Required<Pick<PluginEventTrigger, "obsEventName">> & ObsTarget;
export type ProviderEvent<E extends EventName> = E extends `${infer Source}:${infer Event}`
  ? {
      readonly type: "event";
      readonly source: Source extends "*" ? "" : Source;
      readonly event: Event;
    } & (E extends Protocol
      ? Readonly<ProtocolOptions>
      : Source extends "obs"
        ? Readonly<ObsTarget>
        : {})
  : never;
/** Catalog wildcards use "*". OBS events follow the built-in engine unless given a connection UUID or setting reference. */
export function event<const E extends EventName>(
  name: E,
  ...options: E extends Protocol
    ? [options: ProtocolOptions]
    : E extends `obs:${string}`
      ? [options?: ObsTarget]
      : []
): ProviderEvent<E> {
  const separator = name.indexOf(":");
  const source = name.slice(0, separator);
  // A shared options object can itself be a trigger. Only the selected catalog
  // event determines the source, the route and the shape of the handler input.
  const selectors = options[0];
  return {
    type: "event",
    source: source === "*" ? "" : source,
    event: name.slice(separator + 1),
    ...(source === "obs" && selectors?.obsConnectionId !== undefined
      ? { obsConnectionId: selectors.obsConnectionId }
      : {}),
    ...(name === "obs:obs.protocol" && selectors && "obsEventName" in selectors
      ? { obsEventName: selectors.obsEventName }
      : {}),
  } as ProviderEvent<E>;
}
type NamedEvent = NonNullable<PluginEventTrigger["customEvent"]>;
type NamedTypes = {
  string: string;
  number: number;
  boolean: boolean;
  null: null;
  object: Readonly<Record<string, ReadonlyGuestJson>>;
  list: readonly ReadonlyGuestJson[];
};
export type NamedEventFields<C extends NamedEvent> = { readonly name: C["name"] } & {
  readonly [K in keyof C["fields"]]: C["fields"][K] extends keyof NamedTypes
    ? NamedTypes[C["fields"][K]]
    : never;
};

/** Only exact-name events satisfying every declared field reach the handler. */
export function customEvent<const N extends string, const F extends NamedEvent["fields"]>(
  name: N,
  fields: F,
) {
  return { type: "event", source: "core", event: "custom", customEvent: { name, fields } } as const;
}
declare const externalSource: unique symbol;
export type ExternalEvent = Pick<PluginEventTrigger, "type" | "source" | "event"> & {
  readonly [externalSource]: true;
};
/** Explicitly select an event supplied by an external connector outside the catalog. */
export function externalEvent<const S extends string, const E extends string>(source: S, event: E) {
  return { type: "event", source, event } as ExternalEvent & {
    readonly source: S;
    readonly event: E;
  };
}

export type ChatRole = "broadcaster" | "moderator" | "subscriber" | "everyone";
type Scalars = { string: string; boolean: boolean; number: number };
type CommandParameter = { name: string; required: boolean; type: keyof Scalars };
type CommandArguments<T> = T extends { arguments: readonly (infer Arg extends CommandParameter)[] }
  ? {
      readonly [A in Arg as `command.${A["name"]}`]: A["required"] extends true
        ? Scalars[A["type"]]
        : Scalars[A["type"]] | undefined;
    }
  : {};
/** Normalized fields emitted by Live's chat intake. Only role authorizes chat commands. */
export type ChatFields = {
  readonly triggerId?: string;
  readonly name: string;
  readonly username?: string;
  readonly message_id?: string;
  readonly channel_id: string;
  readonly chat_id: string;
  readonly reply_to?: string;
  readonly command: string;
  readonly args: string;
  readonly message: string;
  readonly role: ChatRole;
  readonly userId: string;
  readonly chat: ImmutableGuestValue<PluginChatMetadata>;
  readonly mentions_status?: "available" | "overflow";
  readonly mentions?: readonly {
    readonly userId: string;
    readonly username: string;
    readonly name: string;
  }[];
  readonly firstMessage?: boolean;
  readonly firstWordsUntilReset?: boolean;
  readonly stream3FirstVisit?: { readonly sessionId: string; readonly observedAt: number };
};
export type InputFields = Readonly<Record<string, keyof Scalars | "json">>;
type SuppliedFields<I> = {
  readonly [K in keyof I]?: I[K] extends keyof Scalars ? Scalars[I[K]] : ReadonlyGuestJson;
};
type Control = NonNullable<CommunityAppManifest["controls"]>[number];
type ControlValue<T> = T extends { type: "choice"; options: readonly { value: infer V }[] }
  ? V
  : T extends { type: "boolean" | "number" }
    ? Scalars[T["type"]]
    : T extends { type: "twitch-reward" }
      ? { readonly id: string; readonly title: string; readonly cost: number }
      : T extends { type: "text" }
        ? string
        : ReadonlyGuestJson;
type Keys<U> = U extends unknown ? keyof U : never;
type At<U, K extends PropertyKey> = U extends unknown
  ? K extends keyof U
    ? U[K]
    : undefined
  : never;
type RequiredKeys<U> = {
  [K in keyof U & string]: [U] extends [Record<K, unknown>] ? K : never;
}[keyof U & string];
type Merge<U> = {
  readonly [K in RequiredKeys<U>]: At<U, K>;
} & {
  readonly [K in Exclude<Keys<U>, RequiredKeys<U>>]?: At<U, K>;
};
type DynamicFields = Readonly<Record<string, ReadonlyGuestJson | undefined>>;
type ControlFields<C extends Control> = C extends Control
  ? (C extends { fields: infer F } ? ImmutableGuestValue<F> : {}) &
      (C extends { inputs: readonly (infer I extends { key: string })[] }
        ? { readonly [F in I as F["key"]]: ControlValue<F> }
        : {})
  : never;
/** An authorized manual caller need not provide fields from an owner panel. */
export type OwnerFields<P, I = {}> = SuppliedFields<I> &
  (P extends { controls: readonly (infer C extends Control)[] }
    ? Partial<Merge<ControlFields<C>>>
    : keyof I extends never
      ? DynamicFields
      : {});
type Routed<
  Kind extends string,
  Type extends string,
  Source extends string,
  Name extends string,
  Fields,
> = {
  readonly kind: Kind;
  readonly type: Type;
  readonly source: Source;
  readonly event: Name;
  readonly fields: Fields;
};
type CatalogFields<Key> = Key extends EventName
  ? ImmutableGuestValue<PluginEventFields[Key]>
  : DynamicFields;
type EventRoute<S extends string, E extends string, F> = Routed<`${S}:${E}`, "event", S, E, F>;
/** Narrow by type, source, event or kind before using variant-specific fields. */
export type TriggerContext<T, P = {}, I = {}> = T extends {
  type: "chat";
  provider: infer Provider extends string;
}
  ? Routed<"chat", "chat", Provider, "command", ChatFields & CommandArguments<T>>
  : T extends { type: "timer" }
    ? Routed<
        "timer",
        "timer",
        "timer",
        "timer",
        { readonly triggerId?: string; readonly triggeredAt?: never }
      >
    : T extends { type: "cron" }
      ? Routed<
          "cron",
          "timer",
          "timer",
          "cron",
          {
            readonly triggerId?: string;
            readonly triggeredAt: string;
            readonly expression: string;
            readonly timezone: string;
          }
        >
      : T extends { type: "manual" }
        ? Routed<"manual", "manual", string, "manual", OwnerFields<P, I>>
        : T extends { type: "obs"; event: infer E extends keyof PluginObsEvents }
          ? EventRoute<"obs", PluginObsEvents[E], CatalogFields<`obs:${PluginObsEvents[E]}`>>
          : T extends { type: "value" }
            ? EventRoute<string, "automation.value", CatalogFields<"automation:automation.value">>
            : T extends {
                  source: "core";
                  event: "custom";
                  customEvent: infer C extends NamedEvent;
                }
              ? EventRoute<"core", "custom", NamedEventFields<C>>
              : T extends Pick<PluginEventTrigger, "source" | "event">
                ? EventRoute<
                    T["source"] extends "" ? string : T["source"],
                    T["event"],
                    PluginEventKey<T> extends infer K extends EventName
                      ? ImmutableGuestValue<PluginEventFields[K]>
                      : DynamicFields
                  >
                : never;
// A catalog event may combine named fields with an open dictionary. Keep that
// intersection intact unless distinct trigger payloads actually need merging.
type IsUnion<T, All = T> = T extends unknown ? ([All] extends [T] ? false : true) : never;
export type EventPayload<T, P = {}, I = {}> =
  true extends IsUnion<T>
    ? Merge<TriggerContext<T, P, I>["fields"]>
    : TriggerContext<T, P, I>["fields"];

/** Share a pure helper across handlers without losing the names of event fields. */
export type SharedContext<C extends { readonly event: unknown }> = C & {
  readonly event: Partial<Merge<C["event"]>>;
};
