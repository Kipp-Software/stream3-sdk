// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type {
  CommunityActionSource,
  RequiredPluginGrantInputs,
  communityGrantBindings,
} from "../generated/compiler.mjs";
import type {
  DeveloperOperationInputs,
  DeveloperOperationOutputs,
  DeveloperConnectionOperationId,
} from "../generated/guest.js";
import type { GuestContext, ImmutableGuestValue } from "./guest.js";
import type { SettingMap } from "./settings.js";
type Step = Extract<CommunityActionSource["steps"][number], { type: "script" }>;
export type OperationId = keyof DeveloperOperationInputs;
export type OperationGrant = Step["capabilities"]["operations"][number];
export type VariableGrant = Step["capabilities"]["variables"][number];
type OperationInputs<Id extends OperationId> = ImmutableGuestValue<DeveloperOperationInputs[Id]>;
type Limits<Id extends OperationId> = Id extends keyof RequiredPluginGrantInputs
  ? {
      readonly inputs: Partial<OperationInputs<Id>> & {
        readonly [K in RequiredPluginGrantInputs[Id][number]]-?: NonNullable<
          DeveloperOperationInputs[Id][K & keyof DeveloperOperationInputs[Id]]
        >;
      };
    }
  : { readonly inputs?: Partial<OperationInputs<Id>> };
type ViewerGrant<Id extends OperationId> = Id extends "core.viewer-batch"
  ? {
      readonly inputs:
        | { readonly mode: "erase-viewer"; readonly userIds: readonly [string] }
        | {
            readonly mode: Exclude<
              DeveloperOperationInputs["core.viewer-batch"]["mode"],
              "erase-viewer"
            >;
          };
    }
  : {};
type ObsOperation = Extract<DeveloperConnectionOperationId, `obs.${string}` | `obs-read.${string}`>;
type ObsAlias<P> = P extends { settings: infer S }
  ? {
      [K in keyof SettingMap<S>]: SettingMap<S>[K] extends { type: "connection"; provider: "obs" }
        ? `$${K & string}`
        : never;
    }[keyof SettingMap<S>]
  : never;
// Preserve completion for installer bindings while accepting computed target IDs.
type ObsTarget<P> = "native" | ObsAlias<P> | (string & {});
type ScopedPermission<Id extends OperationId, P> = { readonly id: Id } & Limits<Id> &
  ViewerGrant<Id> &
  (Id extends DeveloperConnectionOperationId
    ? { readonly connectionId: Id extends ObsOperation ? ObsTarget<P> : string }
    : { readonly connectionId?: never });
export type Permission<P = undefined> =
  | Exclude<OperationId, DeveloperConnectionOperationId | keyof RequiredPluginGrantInputs>
  | { [Id in OperationId]: ScopedPermission<Id, P> }[OperationId];

// Check references after literal inference. Live validates concrete IDs at installation.
type ObsBinding<G> = G extends { id: ObsOperation; connectionId: infer C }
  ? Extract<C, `$${string}`>
  : never;
export type ValidConnections<P, O> = O extends { permissions: readonly (infer G)[] }
  ? ObsBinding<G> extends ObsAlias<P>
    ? unknown
    : { permissions: "Bind OBS operations to an OBS connection setting" }
  : unknown;
export type Allowed<P> = P extends OperationId
  ? P
  : P extends { id: infer Id extends OperationId }
    ? Id
    : never;
// Live substitutes setting references at install time. Literal restrictions, on
// the other hand, must be present even for otherwise optional operation fields.
type Binding<T> = T extends `$${string}` ? string : T;
type Bindings = typeof communityGrantBindings;
type BindingFields<P> = {
  [K in keyof Bindings]: Allowed<P> extends Bindings[K][number] ? K : never;
}[keyof Bindings];
type Fixed<P> = P extends { inputs: infer Inputs }
  ? {
      [K in keyof Inputs]: K extends Exclude<
        BindingFields<P>,
        Inputs extends { provider: "twitch" } ? never : "broadcasterId"
      >
        ? Binding<Inputs[K]>
        : Inputs[K];
    }
  : {};
type Restricted<Id extends OperationId, P> = Id extends "core.viewer-query"
  ? P extends { inputs: { includeAliases: true } }
    ? {}
    : { includeAliases?: false }
  : Id extends "core.delete-message"
    ? P extends { inputs: { botId: string } }
      ? {}
      : { botId?: never }
    : Id extends "discord.send"
      ? P extends { inputs: { forumAction: unknown } }
        ? {}
        : { forumAction?: never }
      : {};
type ViewerTarget<Id extends OperationId, P> = Id extends
  | "core.viewer-batch"
  | "core.viewer-query"
  | "core.viewer-delete"
  ? (P extends { inputs: { population: `selected-${string}` } }
      ? { readonly userIds: readonly string[] }
      : { readonly userIds?: never }) &
      (Id extends "core.viewer-batch" ? { readonly expectedRevision: number } : {})
  : {};
type Input<Id extends OperationId, P> = OperationInputs<Id> &
  Fixed<P> &
  Restricted<Id, P> &
  ViewerTarget<Id, P>;
// Distribute over grants, not over individual fields. An input pinned on one
// connection cannot be used with a different connection for the same operation.
type GrantedInput<P, Id extends OperationId> = P extends Id | { id: Id } ? Input<Id, P> : never;
export type GrantedParameters<P, Id extends OperationId> = Id extends DeveloperConnectionOperationId
  ? P extends { id: Id; connectionId: infer C }
    ? [input: Input<Id, P>, connectionId: Binding<C>]
    : never
  : {} extends GrantedInput<P, Id>
    ? [input?: GrantedInput<P, Id>]
    : [input: GrantedInput<P, Id>];
export type AuthorizedOperations<P> = {
  invoke<Id extends Allowed<P>>(
    ...args: Id extends OperationId ? [id: Id, ...args: GrantedParameters<P, Id>] : never
  ): Promise<DeveloperOperationOutputs[Id]>;
};
type Variables = GuestContext["variables"];
type Access<
  V extends VariableGrant,
  M extends Exclude<keyof Variables, "commit">,
> = V extends VariableGrant
  ? true extends V[M extends "get" ? "read" : "write"]
    ? Parameters<Variables[M]> extends [string, string, ...infer Tail]
      ? [scope: V["scope"], key: `${V["keyPrefix"]}${string}`, ...Tail]
      : never
    : never
  : never;
type Change = Parameters<Variables["commit"]>[0][number];
type AllowedChange<V extends VariableGrant> = V extends VariableGrant
  ? true extends V["read"] & V["write"]
    ? V["scope"] extends `viewer:${string}`
      ? Change & { scope: V["scope"]; key: `${V["keyPrefix"]}${string}` }
      : never
    : never
  : never;
type VariableArgs<V extends VariableGrant, M extends keyof Variables> = M extends "commit"
  ? [AllowedChange<V>] extends [never]
    ? never
    : [changes: readonly AllowedChange<V>[]]
  : M extends Exclude<keyof Variables, "commit">
    ? Access<V, M>
    : never;
export type GrantedVariables<V extends VariableGrant> = {
  readonly [M in keyof Variables as [VariableArgs<V, M>] extends [never] ? never : M]: (
    ...args: VariableArgs<V, M>
  ) => ReturnType<Variables[M]>;
};
