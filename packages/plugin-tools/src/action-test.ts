// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  communitySettingDefaults,
  permitsDeveloperOperation,
  resolveCommunityGrants,
  resolveActionArguments,
  validateScriptResult,
} from "../generated/compiler.mjs";
import {
  actionGrants,
  actionResult,
  bindAudience,
  audienceBindings,
  actionTrigger,
  collectionBindings,
  bindCollection,
  bindRequest,
  providerBindings,
  publishedSettings,
  readSettings,
  settingFields,
} from "@stream3/plugin/action-bridge";
import type {
  ActionHandler,
  ActionOptions,
  PluginDefinition,
  Workflow,
} from "@stream3/plugin/actions";
import { checkVariable, checkVariableCommit } from "./variable-access.js";
import type {
  GuestContext,
  GuestJson,
  GuestResult,
  ReadonlyGuestJson,
} from "@stream3/plugin/guest";

type Action = { options: ActionOptions; execute: (ctx: never) => unknown };
type Plugin = PluginDefinition & { actions: Record<string, Action | Workflow> };
type ActionKey<P extends Plugin> = {
  [K in keyof P["actions"]]: P["actions"][K] extends Action ? K : never;
}[keyof P["actions"] & string];
type Context<A> = A extends { execute: (ctx: infer C) => unknown }
  ? A extends { options: { settings: true } }
    ? Promise<C>
    : C
  : never;
type Invoke = (
  id: string,
  input?: Record<string, GuestJson>,
  connectionId?: string,
) => Promise<unknown>;

type Bindings = Readonly<Record<string, string | number | boolean>>;

function actionTest(plugin: Plugin, key: string, bindings?: Bindings) {
  const action = plugin.actions[key];
  if (!Object.hasOwn(plugin.actions, key) || !action || !("execute" in action))
    throw Error("Choose a plugin.action handler for " + key);
  const { options, execute } = action;
  const settings = settingFields(plugin.settings);
  const services = audienceBindings(options, settings, plugin.resources?.currencies);
  const grants = resolveCommunityGrants(
    options.name,
    actionGrants(plugin.id, options, services),
    settings,
    bindings,
  );
  const variables = options.variables ?? [];
  const fields = options.settings ? publishedSettings(settings, communitySettingDefaults) : [];
  const providers = providerBindings(options.permissions);
  const schema = options.arguments === "dynamic" ? undefined : options.arguments;
  function context(guest: GuestContext) {
    const invoke: Invoke = async (operation, ...args) => {
      const [input = {}, connectionId] = args;
      if (!permitsDeveloperOperation(grants, { operation, input, connectionId }))
        throw Error("Operation is outside this script's declared grants");
      return (guest.operations.invoke as Invoke)(operation, ...args);
    };
    const ctx: GuestContext = {
      ...guest,
      arguments: Object.freeze({ ...resolveActionArguments(schema, guest.arguments ?? {}) }),
      operations: { invoke: invoke as GuestContext["operations"]["invoke"] },
      variables: {
        async get(scope, key) {
          checkVariable(variables, "get", scope, key);
          return guest.variables.get(scope, key);
        },
        async set(scope, key, value) {
          checkVariable(variables, "set", scope, key, value);
          return guest.variables.set(scope, key, value);
        },
        async increment(scope, key, amount = 1) {
          checkVariable(variables, "increment", scope, key, amount);
          return guest.variables.increment(scope, key, amount);
        },
        async delete(scope, key) {
          checkVariable(variables, "delete", scope, key);
          return guest.variables.delete(scope, key);
        },
        async commit(changes) {
          checkVariableCommit(variables, changes);
          return guest.variables.commit(changes);
        },
      },
    };
    const make = (settings: unknown) =>
      Object.freeze({
        ...ctx,
        trigger: actionTrigger(ctx, options.inputFields),
        event: ctx.input,
        field: (name: string) => ctx.input[name],
        settings,
        ...bindAudience(ctx, plugin.id, settings, services),
        providers: Object.fromEntries(
          Array.from(providers, ([name, methods]) => [
            name,
            Object.fromEntries(
              Array.from(methods, ([method, id]) => [method, invoke.bind(null, id)]),
            ),
          ]),
        ),
        requests: Object.fromEntries(
          (options.requests ?? []).map((id) => [id, bindRequest(ctx, plugin.id, id)]),
        ),
        collections: Object.fromEntries(
          Array.from(collectionBindings(options), ([id, verbs]) => [
            id,
            bindCollection(ctx, id, [...verbs]),
          ]),
        ),
      });
    const read = () => readSettings(ctx, plugin.id, fields);
    return options.settings === true
      ? read().then(make)
      : make(options.settings === "lazy" ? read : {});
  }
  const handle: ActionHandler = async (guest) => {
    const output = await execute((await context(guest)) as never);
    const result =
      options.result === "step"
        ? (output as GuestResult)
        : actionResult(output as Readonly<Record<string, ReadonlyGuestJson>> | void);
    validateScriptResult(result);
    return result;
  };
  return { context, handle };
}

/** Adapt a trusted local guest double to the selected action's inferred context.
 * Only eager settings need an asynchronous read before the context is ready. */
export function toActionContext<P extends Plugin, K extends ActionKey<P>>(
  plugin: P,
  action: K,
  guest: GuestContext,
  bindings?: Bindings,
): Context<P["actions"][K]> {
  return actionTest(plugin, action, bindings).context(guest) as Context<P["actions"][K]>;
}

/** Exercise a trusted local handler against a guest double with its declared grants. */
export function toGuestHandler<P extends Plugin, K extends ActionKey<P>>(
  plugin: P,
  action: K,
  bindings?: Bindings,
): ActionHandler {
  return actionTest(plugin, action, bindings).handle;
}
