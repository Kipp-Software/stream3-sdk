// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { communitySettingDefaults } from "../generated/compiler.mjs";
import type { InputFields } from "./events.js";
import type { ActionOptions } from "./actions.js";
import type {
  GuestContext,
  GuestJson,
  GuestResult,
  OperationInputs,
  ReadonlyGuestJson,
} from "./guest.js";
import type { OperationGrant, Permission } from "./permissions.js";
import { providerName } from "./providers.js";
import {
  audienceOperations,
  currencyOperations,
  payoutRule,
  type Eligibility,
  type ManifestCurrency,
  type CurrencyVerb,
  type AudienceVerb,
} from "./loyalty.js";
import type { CollectionVerb } from "./storage.js";
import type { Settings, Setting } from "./settings.js";

type SettingDefaults = typeof communitySettingDefaults;

export function operationGrants(permissions: readonly Permission[] = []): OperationGrant[] {
  return permissions.map((p) => (typeof p === "string" ? { id: p } : (p as OperationGrant)));
}

type Account = { platform: ManifestCurrency["platform"]; accountSetting: string };
type ServiceBindings = {
  audience?: Account & { access: readonly AudienceVerb[] };
  currencies: (Account & { id: string; access: readonly CurrencyVerb[] })[];
};
function validateAccess(verbs: readonly string[], allowed: readonly string[]) {
  if (
    !Array.isArray(verbs) ||
    !verbs.length ||
    new Set(verbs).size !== verbs.length ||
    verbs.some((verb) => !allowed.includes(verb))
  )
    throw Error("Grant distinct methods from " + allowed.join(", "));
}
export function audienceBindings(
  options: ActionOptions,
  fields: readonly Setting[],
  definitions: readonly Pick<ManifestCurrency, "id" | "platform" | "accountSetting">[] = [],
): ServiceBindings {
  const bindings: ServiceBindings = { currencies: [] };
  if (options.audience === undefined && options.currencies === undefined) return bindings;
  if (options.settings !== true)
    throw Error("Set settings: true to bind audience or currency accounts");
  if (options.audience !== undefined) {
    const audience = options.audience;
    if (
      !audience ||
      Object.keys(audience).some((key) => key !== "access" && key !== "accountSetting")
    )
      throw Error("Choose an audience accountSetting and access methods");
    validateAccess(audience.access, Object.keys(audienceOperations));
    const field = fields.find((f) => f.key === audience.accountSetting);
    if (field?.type !== "account" || !field.required)
      throw Error("Bind audience to a required account setting");
    bindings.audience = { ...audience, platform: field.provider };
  }
  if (options.currencies !== undefined) {
    if (
      !options.currencies ||
      typeof options.currencies !== "object" ||
      Array.isArray(options.currencies) ||
      !Object.keys(options.currencies).length
    )
      throw Error("Grant currencies by declared ID and method");
    for (const [id, access] of Object.entries(options.currencies)) {
      if (!access) throw Error("Grant a currency method");
      validateAccess(access, Object.keys(currencyOperations));
      const currency = definitions.find((c) => c.id === id);
      if (!currency) throw Error("Undeclared currency " + id);
      const { accountSetting, platform } = currency;
      bindings.currencies.push({ id, platform, accountSetting, access });
    }
  }
  return bindings;
}

function baseGrants(options: ActionOptions) {
  const operations = operationGrants(options.permissions);
  for (const [collection, verbs] of Object.entries(options.collections ?? {})) {
    for (const verb of verbs ?? [])
      operations.push({ id: `core.collection-${verb}`, inputs: { collection } });
  }
  return operations;
}

/** The compiler and local tests derive exactly the same fixed grants. */
export function actionGrants(appId: string, options: ActionOptions, services: ServiceBindings) {
  const operations = baseGrants(options);
  if (options.settings) operations.push({ id: "core.community-settings", inputs: { appId } });
  for (const requestId of options.requests ?? [])
    operations.push({ id: "core.community-request", inputs: { appId, requestId } });
  const audience = services.audience;
  if (audience) {
    const inputs = { platform: audience.platform, accountId: "$" + audience.accountSetting };
    for (const method of audience.access)
      operations.push({
        id: audienceOperations[method],
        inputs: method === "eligible" ? { ...inputs, source: "stream" } : inputs,
      });
  }
  for (const { id: currency, access, platform, accountSetting } of services.currencies) {
    const inputs = { appId, currency, platform, accountId: "$" + accountSetting };
    for (const method of access)
      operations.push({
        id: currencyOperations[method],
        inputs:
          method === "setChat" || method === "setWatchTime"
            ? { ...inputs, rule: payoutRule[method] }
            : inputs,
      });
  }
  return operations;
}

export function providerBindings(permissions: readonly Permission[] = []) {
  const providers = new Map<string, Map<string, string>>();
  for (const p of permissions) {
    const id = typeof p === "string" ? p : p.id;
    const [domain, method] = id.split(".");
    const key = providerName(domain);
    const ops = providers.get(key) ?? new Map<string, string>();
    ops.set(providerName(method), id);
    providers.set(key, ops);
  }
  return providers;
}

export function settingFields(settings?: Settings): readonly Setting[] {
  return Array.isArray(settings)
    ? settings
    : Object.entries(settings ?? {}).map(([key, value]) => ({ ...value, key }));
}

type Property = string | number | boolean;
type PublishedSetting =
  | [key: string, fallback?: Property]
  | [key: string, rows: string, defaults: Readonly<Record<string, Property>>];

/** Only public keys and their defaults belong in a compiled action. */
export function publishedSettings(
  fields: readonly Setting[],
  communitySettingDefaults: SettingDefaults,
): PublishedSetting[] {
  return fields.flatMap<PublishedSetting>((field) => {
    if (field.type === "secret" || field.type === "observe" || field.type === "view") return [];
    if (field.type === "repeat")
      return [
        [field.key, JSON.stringify(field.rows ?? []), communitySettingDefaults(field.fields)],
      ];
    return "default" in field && field.default !== undefined
      ? [[field.key, field.default]]
      : [[field.key]];
  });
}

type CollectionMethod = CollectionVerb | "set" | "remove";
export function collectionBindings(options: ActionOptions) {
  const ids = new Map<string, Set<CollectionMethod>>();
  for (const grant of baseGrants(options)) {
    const name = grant.inputs?.collection;
    if (typeof name !== "string" || !grant.id.startsWith("core.collection-")) continue;
    const verbs = ids.get(name) ?? new Set<CollectionMethod>();
    verbs.add(grant.id.slice("core.collection-".length) as CollectionVerb);
    if (grant.id === "core.collection-mutate" && grant.inputs?.changes === undefined) {
      verbs.add("set");
      verbs.add("remove");
    }
    ids.set(name, verbs);
  }
  return ids;
}

// Keep the leaf functions below self-contained. The compiler embeds only the
// functions needed by a given action. Direct tests call the same functions.
export async function readSettings(ctx: GuestContext, appId: string, fields: PublishedSetting[]) {
  const { values } = await ctx.operations.invoke("core.community-settings", { appId });
  return Object.freeze(
    Object.fromEntries(
      fields.map(([key, fallback, defaults]) => {
        const value = values[key] ?? fallback;
        if (!defaults) return [key, value];
        const rows: Record<string, Property>[] = JSON.parse(value as string);
        return [key, Object.freeze(rows.map((row) => Object.freeze({ ...defaults, ...row })))];
      }),
    ),
  );
}

/** Embedded verbatim into authorized actions. Always apply the reviewed account last. */
export function bindAudience(
  ctx: GuestContext,
  appId: string,
  settings: unknown,
  bindings: ServiceBindings,
) {
  function scope({ platform, accountSetting }: Account) {
    const accountId = (settings as Record<string, unknown>)[accountSetting];
    if (typeof accountId !== "string" || !accountId) throw Error("Choose a channel in Settings");
    return { platform, accountId };
  }
  const audience: Record<string, unknown> = {};
  if (bindings.audience) {
    const bound = scope(bindings.audience);
    for (const method of bindings.audience.access) {
      if (method === "get")
        audience.get = (userId: string) =>
          ctx.operations.invoke("core.audience-stats", { ...bound, userId });
      if (method === "eligible")
        audience.eligible = (criteria: Eligibility) =>
          ctx.operations.invoke("core.audience-query", {
            since: 0,
            limit: 40,
            cursor: "",
            ...criteria,
            ...bound,
            source: "stream",
          });
      if (method === "history")
        audience.history = (userId: string, page: { cursor?: number; limit?: number } = {}) =>
          ctx.operations.invoke("core.audience-history", { ...page, ...bound, userId });
    }
  }
  const currencies = Object.fromEntries(
    bindings.currencies.map((c) => {
      const bound = { ...scope(c), currency: c.id, appId };
      const methods: Record<string, unknown> = {};
      for (const verb of c.access) {
        if (verb === "get")
          methods.get = (userId: string) =>
            ctx.operations.invoke("core.currency-get", { ...bound, userId });
        if (verb === "rules")
          methods.rules = () => ctx.operations.invoke("points.payout-rules", bound);
        if (verb === "setChat" || verb === "setWatchTime")
          methods[verb] = (
            state: Pick<OperationInputs["points.payout-state"], "expectedRevision" | "enabled">,
          ) =>
            ctx.operations.invoke("points.payout-state", {
              ...state,
              ...bound,
              rule: verb === "setChat" ? "chat" : "watch-time",
            });
        if (verb === "spend")
          methods.spend = (
            request: Pick<
              OperationInputs["core.currency-spend"],
              "userId" | "amount" | "transactionId" | "delivery"
            >,
          ) => ctx.operations.invoke("core.currency-spend", { ...request, ...bound });
      }
      return [c.id, Object.freeze(methods)];
    }),
  );
  return { currencies: Object.freeze(currencies), audience: Object.freeze(audience) };
}

export function bindRequest(ctx: GuestContext, appId: string, requestId: string) {
  return (parameters: Record<string, string> = {}, body?: GuestJson) =>
    ctx.operations.invoke("core.community-request", {
      appId,
      requestId,
      parameters,
      ...(body === undefined ? {} : { body }),
    });
}

export function actionTrigger(
  ctx: GuestContext,
  schema?: InputFields,
  aliases?: Record<string, string>,
) {
  const trigger = ctx.trigger ?? { type: "manual", source: "manual", event: "manual" };
  const source = aliases?.[trigger.source + ":" + trigger.event] ?? trigger.source;
  if (trigger.type === "manual" && schema)
    for (const [name, kind] of Object.entries(schema)) {
      if (Object.hasOwn(ctx.input, name) && kind !== "json" && typeof ctx.input[name] !== kind)
        throw Error("Expected manual input field " + name + " to be " + kind);
    }
  return Object.freeze({
    ...trigger,
    source,
    kind:
      trigger.type === "event"
        ? source + ":" + trigger.event
        : trigger.type === "timer"
          ? trigger.event
          : trigger.type,
    fields: ctx.input,
  });
}
type Page = { cursor?: string; limit?: number };
type Query = Pick<OperationInputs["core.collection-query"], "index"> &
  Partial<Omit<OperationInputs["core.collection-query"], "collection">>;
type Changes = OperationInputs["core.collection-mutate"]["changes"];
type Batch = Omit<OperationInputs["core.collection-batch"], "collection">;
type Transaction = Omit<OperationInputs["core.collection-transaction"], "collection">;
/** A reader never receives write methods. The host validates every invocation. */
export function bindCollection(
  ctx: GuestContext,
  collection: string,
  verbs: readonly CollectionMethod[],
) {
  const entries: Record<string, unknown> = {};
  const mutate = (changes: Changes) =>
    ctx.operations.invoke("core.collection-mutate", { collection, changes });
  for (const verb of verbs) {
    switch (verb) {
      case "get":
        entries.get = async (key: string) =>
          (await ctx.operations.invoke("core.collection-get", { collection, key })).entry;
        break;
      case "list":
        entries.list = (page: Page = {}) =>
          ctx.operations.invoke("core.collection-list", {
            cursor: "",
            limit: 20,
            ...page,
            collection,
          });
        break;
      case "query":
        entries.query = (options: Query) =>
          ctx.operations.invoke("core.collection-query", {
            cursor: "",
            limit: 20,
            order: "asc",
            ...options,
            collection,
          });
        break;
      case "mutate":
        entries.mutate = mutate;
        break;
      case "set":
        entries.set = (key: string, value: GuestJson, expectedRevision: number) =>
          mutate([{ type: "set", key, value, expectedRevision }]);
        break;
      case "remove":
        entries.remove = (key: string, expectedRevision: number) =>
          mutate([{ type: "delete", key, expectedRevision }]);
        break;
      case "batch":
        entries.batch = (options: Batch) =>
          ctx.operations.invoke("core.collection-batch", { ...options, collection });
        break;
      case "transaction":
        entries.transaction = (options: Transaction) =>
          ctx.operations.invoke("core.collection-transaction", { ...options, collection });
        break;
      default:
        throw Error("Unknown collection operation " + (verb satisfies never));
    }
  }
  return Object.freeze(entries);
}

export function actionResult(
  output: Readonly<Record<string, ReadonlyGuestJson>> | void,
): GuestResult {
  return output === undefined ? { type: "stop" } : { type: "continue", output };
}

const json = JSON.stringify;
/** Emit only the explicitly requested operations. Provider functions close over Live's broker. */
export function invocation(
  defaults: SettingDefaults,
  o: ActionOptions | undefined,
  appId: string,
  fields: readonly Setting[],
  routes: ReadonlyMap<string, string>,
  currencies?: readonly ManifestCurrency[],
) {
  if (!o) return "return await __handler.default(ctx);";
  // Match on the installation route, then expose the source the author declared.
  const aliases: Record<string, string> = {};
  for (const trigger of o.triggers ?? [o.trigger]) {
    if (trigger?.type !== "event") continue;
    const route = routes.get(trigger.source);
    if (route) aliases[route + ":" + trigger.event] = trigger.source;
  }
  const trigger = `actionTrigger(ctx,${json(o.inputFields)}${Object.keys(aliases).length ? "," + json(aliases) : ""})`;
  const providers = providerBindings(o.permissions);
  const direct = Array.from(
    providers,
    ([domain, ops]) =>
      json(domain) +
      ":{" +
      Array.from(
        ops,
        ([method, id]) =>
          json(method) + ":(...args)=>ctx.operations.invoke(" + json(id) + ",...args)",
      ).join(",") +
      "}",
  ).join(",");
  const prelude: string[] = [actionTrigger.toString()];
  if (o.requests?.length) prelude.push(bindRequest.toString());
  const requests = (o.requests ?? [])
    .map((id) => `${json(id)}:bindRequest(ctx,${json(appId)},${json(id)})`)
    .join(",");
  const methods = collectionBindings(o);
  if (methods.size) prelude.push(bindCollection.toString());
  const collections = Array.from(
    methods,
    ([id, verbs]) => `[${json(id)}]:bindCollection(ctx,${json(id)},${json([...verbs])})`,
  ).join(",");
  let settings = "{}";
  if (o.settings) {
    prelude.push(readSettings.toString());
    settings = `${o.settings === "lazy" ? "()=>" : "await "}readSettings(ctx,${json(appId)},${json(publishedSettings(fields, defaults))})`;
  }
  let services = "audience:{},currencies:{}";
  if (o.currencies || o.audience) {
    const bindings = audienceBindings(o, fields, currencies);
    prelude.push(bindAudience.toString());
    services = `...bindAudience(ctx,${json(appId)},__settings,${json(bindings)})`;
  }
  if (o.result !== "step") prelude.push(actionResult.toString());
  return `${prelude.join("\n")}
 const __settings=${settings};
 const output=await __handler.default(Object.freeze({...ctx,trigger:${trigger},event:ctx.input,field:key=>ctx.input[key],settings:__settings,${services},providers:{${direct}},requests:{${requests}},collections:{${collections}}}));
 return ${o.result === "step" ? "output" : "actionResult(output)"};`;
}
