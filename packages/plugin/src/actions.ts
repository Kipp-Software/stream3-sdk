// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type {
  HueCommand,
  HueResources,
  CommunityActionSource,
  CommunityAppManifest,
  NativeContinuation,
} from "../generated/compiler.mjs";
import type { GuestContext, GuestResult, ImmutableGuestValue, ReadonlyGuestJson } from "./guest.js";
import type { Settings, SettingValues } from "./settings.js";
import type {
  EventPayload,
  ProviderEvent,
  EventName,
  ExternalEvent,
  TriggerContext,
  InputFields,
} from "./events.js";
import type {
  Permission,
  ValidConnections,
  VariableGrant,
  GrantedVariables,
  AuthorizedOperations,
} from "./permissions.js";
import type { Collections, CollectionAccess } from "./storage.js";
import type {
  AudienceAccess,
  Audience,
  Currencies,
  CurrencyAccess,
  CurrencyDefinition,
  ValidAccess,
  ValidCurrencyAccounts,
} from "./loyalty.js";
import type { Providers } from "./providers.js";
type Resources = NonNullable<CommunityAppManifest["resources"]>;
export type PluginDefinition = Omit<
  CommunityAppManifest,
  "format" | "version" | "metadata" | "actions" | "settings" | "host" | "resources"
> &
  CommunityAppManifest["metadata"] & {
    resources?: Omit<Resources, "collections" | "jobNamespaces" | "currencies"> &
      Partial<Pick<Resources, "collections" | "jobNamespaces">> & {
        currencies?: readonly CurrencyDefinition[];
      };
    settings?: Settings;
    host?: Omit<CommunityAppManifest["host"], "api">;
  };
type HueRequest<P> = P extends { resources: { hue: { requestId: infer K extends string } } }
  ? K
  : never;
type HueClient = {
  (
    parameters: Record<string, never>,
    command: Extract<HueCommand, { type: "resources" }>,
  ): Promise<{ status: 200; fields: ImmutableGuestValue<HueResources> }>;
  (
    parameters: Record<string, never>,
    command: Extract<HueCommand, { type: "set" }>,
  ): Promise<{ status: 200; fields: { confirmed: true } }>;
};
type Request<P> = P extends {
  requests: readonly (infer R extends NonNullable<CommunityAppManifest["requests"]>[number])[];
}
  ? R
  : never;
type ArrayItem<T> = T extends readonly (infer E)[] ? E : never;
type Keys<R> = R extends { id: infer I extends string } ? I : never;
type PathKeys<Path extends string> = Path extends `${string}{${infer Key}}${infer Rest}`
  ? Key | PathKeys<Rest>
  : never;
type PublicPathKeys<R> = R extends { url: infer Path extends string }
  ? Exclude<
      PathKeys<Path>,
      R extends { secret: { location: "path"; name: infer Name } } ? Name : never
    >
  : never;
type QueryKeys<R> = R extends { query: readonly (infer Key extends string)[] } ? Key : never;
type RequestParameters<R> = [PublicPathKeys<R> | QueryKeys<R>] extends [never]
  ? Record<string, never>
  : { [K in PublicPathKeys<R>]: string } & { [K in QueryKeys<R>]?: string };
type RequestBody<R> = R extends { method: "GET" | "HEAD" }
  ? []
  : [body?: R extends { bodyEncoding: "text" } ? string : ReadonlyGuestJson];
type RequestArguments<R> = [PublicPathKeys<R>] extends [never]
  ? [parameters?: RequestParameters<R>, ...RequestBody<R>]
  : [parameters: RequestParameters<R>, ...RequestBody<R>];
type ResponseField<S> = S extends { fields: infer Fields }
  ? readonly { readonly [K in keyof Fields]: ReadonlyGuestJson }[]
  : ReadonlyGuestJson;
type RequestFields<R> = (R extends { select: infer S }
  ? { readonly [K in keyof S]: ResponseField<S[K]> }
  : {}) &
  (R extends { responseHeaders: infer Headers }
    ? { readonly [H in keyof Headers]: string | null }
    : {}) &
  (R extends { responseText: infer Text extends string } ? { readonly [T in Text]: string } : {});
type Trigger = CommunityActionSource["triggers"][number];
type Field = NonNullable<CommunityActionSource["argumentSchema"]>[string];
export type ActionArguments = Readonly<
  Record<
    string,
    Field & ({ required: true; default?: never } | { required?: false; default?: unknown })
  >
>;
type ArgumentType = {
  [Kind in Field["type"]]: ImmutableGuestValue<
    Exclude<Extract<Field, { type: Kind }>["default"], undefined>
  >;
};
export type ArgumentValues<A> = A extends "dynamic"
  ? Readonly<Record<string, ReadonlyGuestJson | undefined>>
  : {
      readonly [K in keyof A]: A[K] extends { type: infer T extends keyof ArgumentType }
        ? A[K] extends { required: true } | { default: unknown }
          ? ArgumentType[T]
          : ArgumentType[T] | undefined
        : never;
    };
type SelectedPermissions<O> = O extends { permissions: readonly (infer G extends Permission)[] }
  ? G
  : never;
type EventSelectors = Omit<Extract<Trigger, { type: "event" }>, "source" | "event" | "type">;
type WebhookEvent =
  | { type: "event"; source: `webhook:${string}` | `wh_${string}`; event: string }
  | { type: "event"; source: "streamlabs" | "streamelements"; event: "tip" };
type ActionTrigger =
  | ImmutableGuestValue<Exclude<Trigger, { type: "event" }>>
  | ((ProviderEvent<EventName> | WebhookEvent | ExternalEvent) &
      ImmutableGuestValue<EventSelectors>);
type SourceTrigger<O> = O extends { trigger: infer T }
  ? T
  : O extends { triggers: readonly (infer T)[] }
    ? T
    : { type: "manual" };
type Schedule = Omit<
  CommunityActionSource,
  "argumentSchema" | "steps" | "id" | "triggers" | "conditions" | "name"
>;
export type ActionOptions<P extends PluginDefinition | undefined = undefined> =
  Partial<Schedule> & {
    name: string;
    conditions?: ImmutableGuestValue<CommunityActionSource["conditions"]>;
    output?: string | null;
    result?: "step";
    onContinue?: ImmutableGuestValue<NativeContinuation>;
    arguments?: ActionArguments | "dynamic";
    inputFields?: InputFields;
    permissions?: readonly Permission<P>[];
    variables?: readonly VariableGrant[];
    settings?: boolean | "lazy";
    audience?: AudienceAccess<P>;
    currencies?: CurrencyAccess<P>;
    requests?: readonly (P extends PluginDefinition ? Keys<Request<P>> | HueRequest<P> : string)[];
    collections?: P extends PluginDefinition
      ? CollectionAccess<P>
      : CollectionAccess<{ resources: { collections: readonly string[] } }>;
    comment?: string;
  } & (
      | { trigger?: ActionTrigger; triggers?: never }
      | { trigger?: never; triggers: readonly [ActionTrigger, ...ActionTrigger[]] }
    );
type ManualFields<O> = O extends { inputFields: infer I } ? I : {};
type Selected<O, K extends string> = O extends Record<K, infer V> ? ArrayItem<V> : never;
export type ActionContext<
  P extends PluginDefinition = PluginDefinition,
  O extends ActionOptions<P> = { name: string },
> = Pick<GuestContext, "deliveryId" | "log" | "companion"> & {
  readonly arguments: ArgumentValues<O extends { arguments: infer A } ? A : {}>;
  readonly event: O extends unknown ? EventPayload<SourceTrigger<O>, P, ManualFields<O>> : never;
  readonly trigger: O extends unknown
    ? TriggerContext<SourceTrigger<O>, P, ManualFields<O>>
    : never;
  readonly field: (key: string) => ReadonlyGuestJson | undefined;
  readonly settings: O extends { settings: true }
    ? SettingValues<NonNullable<P["settings"]>>
    : O extends { settings: "lazy" }
      ? () => Promise<SettingValues<NonNullable<P["settings"]>>>
      : Record<never, never>;
  readonly operations: AuthorizedOperations<SelectedPermissions<O>>;
  readonly providers: Providers<SelectedPermissions<O>>;
  readonly variables: GrantedVariables<Selected<O, "variables"> & VariableGrant>;
  readonly requests: Record<Extract<HueRequest<P>, Selected<O, "requests">>, HueClient> & {
    [R in Request<P> as Extract<Keys<R>, Selected<O, "requests">>]: (
      ...args: RequestArguments<R>
    ) => Promise<{ status: number; fields: RequestFields<R> }>;
  };
  readonly audience: Audience<O>;
  readonly currencies: Currencies<P, O>;
  readonly collections: Collections<
    P,
    SelectedPermissions<O>,
    O extends { collections: infer C } ? C : {}
  >;
};
/** Use this parameter type on shared functions to request only the services they use. */
export type ActionCapabilities<
  P extends PluginDefinition,
  Grants extends readonly Permission[],
> = Pick<ActionContext<P, { name: string; permissions: Grants }>, "providers" | "collections">;
/** A checked reference to the named output of the preceding handler. */
export const result = {
  field<const Key extends string, const Name extends string = "result">(
    key: Key,
    name: Name = "result" as Name,
  ): `{{result.${Name}.${Key}}}` {
    if (!/^\w+(?:\.\w+)*$/.test(key) || !/^\w+$/.test(name))
      throw Error("Use a quoted template for names containing spaces or punctuation.");
    return `{{result.${name}.${key}}}`;
  },
};

type HandlerResult<O> = O extends { result: "step" }
  ? GuestResult
  : void | Readonly<Record<string, ReadonlyGuestJson>>;
type Exact<O, Spec> = O & Record<Exclude<keyof O, keyof Spec>, never>;
type ExactCollections<P, O> = O extends { collections: infer C }
  ? { collections: Exact<C, CollectionAccess<P>> }
  : unknown;
type ExactArguments<O> = O extends { arguments: infer A extends ActionArguments }
  ? { arguments: { [K in keyof A]: Exact<A[K], Field> } }
  : unknown;
export type ActionHandler = (ctx: GuestContext) => GuestResult | Promise<GuestResult>;
type Step = CommunityActionSource["steps"][number];
type HandlerStep = Omit<Extract<Step, { type: "script" }>, "sourceFile"> & {
  handler: ActionHandler;
};
/** A workflow exposes the full Live step catalog and explicit control flow. */
export type Workflow = Omit<CommunityActionSource, "steps" | "id"> & {
  steps: (Exclude<Step, { type: "script" }> | HandlerStep)[];
};
export function workflow<const W extends Workflow>(definition: Exact<W, Workflow>): W {
  return definition;
}
type SourceValidation<O> = O extends { arguments: infer A extends ActionArguments }
  ? Extract<A[keyof A], { required: true }> extends never
    ? unknown
    : Exclude<SourceTrigger<O>, { type: "manual" }> extends never
      ? unknown
      : { arguments: "Only caller actions can require arguments" }
  : unknown;
type ResultTokens<T> = T extends `{{result.${string}}}`
  ? T
  : T extends object
    ? string extends keyof T
      ? never
      : { [K in keyof T]-?: ResultTokens<T[K]> }[keyof T]
    : never;
type OutputFields<O, R> = R extends object
  ? O extends { result: "step" }
    ? R extends { type: "continue"; output: infer V }
      ? keyof V
      : never
    : keyof R
  : never;
type OutputName<O> = O extends { output: infer Name } ? Name & string : "result";
type CheckedReferences<O, R> = O extends { onContinue: infer Step }
  ? Exclude<
      ResultTokens<Step>,
      `{{result.${OutputName<O>}.${OutputFields<O, R> & string}}}`
    > extends never
    ? unknown
    : { onContinue: "Reference a field returned by this handler" }
  : unknown;
type ManualInputs<O> = O extends { inputFields: InputFields }
  ? Extract<SourceTrigger<O>, { type: "manual" }> extends never
    ? { inputFields: "Select a manual trigger to declare manual inputs" }
    : unknown
  : unknown;
function actionBuilder<P extends PluginDefinition>(owner: P) {
  return <const O extends ActionOptions<P>, R extends HandlerResult<O>>(
    options: Exact<O, ActionOptions<P>> &
      ExactArguments<NoInfer<O>> &
      ExactCollections<P, NoInfer<O>> &
      ValidAccess<P, NoInfer<O>> &
      ValidConnections<P, NoInfer<O>> &
      SourceValidation<NoInfer<O>> &
      ManualInputs<NoInfer<O>> &
      NoInfer<CheckedReferences<O, R>>,
    execute: (ctx: ActionContext<P, O>) => R | Promise<R>,
  ) => ({ owner, options, execute });
}
export type ActionOutput<A> = A extends { execute: (ctx: never) => infer R } ? Awaited<R> : never;
export function definePlugin<const P extends PluginDefinition>(
  definition: Exact<P, PluginDefinition> & ValidCurrencyAccounts<NoInfer<P>>,
) {
  return Object.freeze({
    ...definition,
    action: actionBuilder<P>(definition),
    withActions<
      const A extends Record<
        string,
        Workflow | { owner: P; options: ActionOptions<P>; execute: (ctx: never) => unknown }
      >,
    >(actions: A) {
      return { ...definition, actions };
    },
  });
}
