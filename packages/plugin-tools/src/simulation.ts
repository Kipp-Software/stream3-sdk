// SPDX-License-Identifier: AGPL-3.0-or-later
/// <reference lib="esnext.disposable" preserve="true" />
import {
  communityFieldVisible,
  communityPermissions,
  communitySettingDefaults,
  compileCommunityAppArchive,
  cronWindow,
  migrateCommunitySettings,
  resolveCommunityBindings,
  routeFixture,
  validateCommunitySetting,
  type CompiledCommunityApp,
  type FixtureInput,
  type FixtureMatch,
  type JsonValue,
} from "../generated/compiler.mjs";
import { eventInput } from "./trigger.js";

type Values = Record<string, boolean | number | string>;
type State = {
  app: CompiledCommunityApp;
  permissions: string[];
  schemaVersion: number;
  values: Values;
  references: Record<string, string>;
  active?: CompiledCommunityApp;
};
type Timing = { last?: number; messages: number; finished?: boolean };
type TimerContext = { live?: boolean; messages?: number; stored?: Record<string, JsonValue> };

function bindRoutes(app: CompiledCommunityApp, values: Values) {
  const { automations } = app;
  if (!automations) return app;
  const definitions = automations.definitions.map((action) =>
    resolveCommunityBindings(action, app.manifest.settings ?? [], values),
  );
  return { ...app, automations: { ...automations, definitions } };
}

/**
 * One in-memory profile for checking archive review, setup and routing.
 * Does not contact Live, store credentials, deliver operations or run scripts.
 */
export function createPluginFixture({ now = 0 }: { now?: number } = {}) {
  if (!Number.isSafeInteger(now) || !Number.isFinite(new Date(now).getTime()))
    throw Error("Use an integer time in milliseconds.");
  let state: State | undefined;
  let disposed = false;
  let revision = 0;
  let pairing = 0;
  let clock = now;
  const timers = new Map<string, Timing>();
  const open = () => {
    if (disposed) throw Error("The fixture is closed.");
  };
  const installed = () => {
    open();
    if (!state) throw Error("Install an archive first.");
    return state;
  };
  const missing = (profile: State) =>
    (profile.app.manifest.settings ?? [])
      .filter(
        (field) =>
          (field.required || (field.type === "repeat" && !!field.minRows)) &&
          communityFieldVisible(field, profile.values) &&
          (field.type === "secret"
            ? !Object.hasOwn(profile.references, field.key)
            : profile.values[field.key] === undefined || profile.values[field.key] === ""),
      )
      .map((f) => f.key);
  const active = () => {
    const current = installed();
    if (!current.active) throw Error("Activate the installed actions first.");
    if (missing(current).length) throw Error("Finish setup first.");
    return current.active;
  };
  const status = () => {
    const current = installed();
    return {
      revision,
      active: !!current.active,
      version: current.app.manifest.metadata.version,
      values: { ...current.values },
      secrets: Object.keys(current.references),
      missing: missing(current),
    };
  };
  const review = async (bytes: Uint8Array) => {
    open();
    const { app } = await compileCommunityAppArchive(bytes);
    open();
    if (state && state.app.manifest.metadata.id !== app.manifest.metadata.id)
      throw Error("Remove the installed app before switching IDs.");
    const previous = state?.permissions ?? [];
    const permissions = communityPermissions(app);
    return {
      app,
      permissions,
      added: permissions.filter((item) => !previous.includes(item)),
      removed: previous.filter((item) => !permissions.includes(item)),
    };
  };
  function advance(milliseconds: number, { live, messages = 0, stored = {} }: TimerContext = {}) {
    const app = active();
    const next = clock + milliseconds;
    if (
      !Number.isSafeInteger(milliseconds) ||
      milliseconds < 0 ||
      !Number.isFinite(new Date(next).getTime()) ||
      !Number.isSafeInteger(messages) ||
      messages < 0
    )
      throw Error("Use a nonnegative integer time increment and message count.");
    const routes: FixtureMatch[] = [];
    const scheduled = new Map(timers);
    for (const definition of app.automations?.definitions ?? []) {
      for (const [index, trigger] of definition.triggers.entries()) {
        if (trigger.enabled === false || (trigger.type !== "timer" && trigger.type !== "cron"))
          continue;
        const key = JSON.stringify([definition.id, trigger.triggerId ?? index]);
        const previous = timers.get(key);
        if (previous?.finished) continue;
        const last = previous?.last;
        let fire = false;
        const fields: Record<string, JsonValue> = trigger.triggerId
          ? { triggerId: trigger.triggerId }
          : {};
        if (trigger.type === "cron") {
          const window = cronWindow(
            trigger,
            last === undefined ? undefined : Math.floor(last / 60000),
            next,
            live,
          );
          scheduled.set(key, { last: window.cursor * 60000, messages: 0 });
          for (const at of window.due)
            routes.push(
              ...routeFixture(
                app,
                {
                  id: key + ":" + at,
                  type: "timer",
                  source: "timer",
                  event: "cron",
                  userId: "",
                  fields: {
                    ...fields,
                    expression: trigger.expression,
                    timezone: trigger.timezone,
                    triggeredAt: new Date(at).toISOString(),
                  },
                },
                stored,
                { action: definition.id, trigger: index },
              ),
            );
          continue;
        } else {
          if (trigger.maxSeconds !== undefined) throw Error("Random timer intervals require Live.");
          // Live initializes the interval at deployment even when its gates
          // are closed. Chat before activation is not part of this interval.
          if (last === undefined && trigger.first !== "immediate") {
            scheduled.set(key, { last: next, messages: 0 });
            continue;
          }
          const count = (previous?.messages ?? 0) + messages;
          if (
            (last !== undefined && next - last < trigger.seconds * 1000) ||
            (trigger.liveOnly && !live) ||
            count < (trigger.minMessages ?? 0)
          ) {
            scheduled.set(key, { last, messages: count });
            continue;
          }
          fire = true;
          scheduled.set(key, { last: next, messages: 0, finished: trigger.once });
        }
        if (fire)
          routes.push(
            ...routeFixture(
              app,
              {
                id: key + ":" + next,
                type: "timer",
                source: "timer",
                event: trigger.type,
                userId: "",
                fields,
              },
              stored,
              { action: definition.id, trigger: index },
            ),
          );
      }
    }
    clock = next;
    timers.clear();
    for (const [key, entry] of scheduled) timers.set(key, entry);
    return routes;
  }
  const remove = () => {
    open();
    state = undefined;
    revision++;
    pairing++;
    timers.clear();
  };
  return {
    status,
    async review(bytes: Uint8Array) {
      const { app, ...permissions } = await review(bytes);
      return { ...permissions, metadata: { ...app.manifest.metadata }, revision };
    },
    async install(
      bytes: Uint8Array,
      approval: { permissions: readonly string[]; revision: number },
    ) {
      const { app, permissions, added } = await review(bytes);
      open();
      if (
        approval.revision !== revision ||
        JSON.stringify(approval.permissions) !== JSON.stringify(permissions)
      )
        throw Error("Review and approve this archive’s current permissions.");
      const manifest = app.manifest;
      const fields = manifest.settings ?? [];
      const schemaVersion = manifest.settingsVersion ?? 1;
      const migrated = migrateCommunitySettings(
        state ?? { schemaVersion, values: {}, references: {} },
        schemaVersion,
        manifest.settingsMigrations ?? [],
      );
      if (migrated.collectionSteps.length) throw Error("Collection migrations require Live.");
      const values = communitySettingDefaults(fields);
      const references: Record<string, string> = {};
      for (const field of fields) {
        const previous = migrated.values[field.key];
        if (field.type === "secret") {
          if (!added.length && migrated.references[field.key]) references[field.key] = "fixture";
        } else if (previous !== undefined) {
          validateCommunitySetting(field, previous);
          values[field.key] = previous;
        }
      }
      state = { app, permissions, schemaVersion, values, references };
      revision++;
      pairing++;
      timers.clear();
      return status();
    },
    configure({
      values = {},
      secrets = {},
    }: {
      values?: Values;
      secrets?: Record<string, boolean>;
    }) {
      const current = installed();
      const fields = current.app.manifest.settings ?? [];
      const updated = { ...current.values };
      const references = { ...current.references };
      for (const [key, value] of Object.entries(values)) {
        const field = fields.find((f) => f.key === key);
        if (!field || field.type === "secret") throw Error("Unknown public setting " + key);
        validateCommunitySetting(field, value);
        updated[key] = value;
      }
      for (const [key, present] of Object.entries(secrets)) {
        if (
          typeof present !== "boolean" ||
          !fields.some((f) => f.type === "secret" && f.key === key)
        )
          throw Error("Simulate each declared credential using a boolean only.");
        if (present) references[key] = "fixture";
        else delete references[key];
      }
      const active = current.active && bindRoutes(current.app, updated);
      state = { ...current, values: updated, references, active };
      revision++;
      return status();
    },
    activate(context: TimerContext = {}) {
      const current = installed();
      const required = missing(current);
      if (required.length) throw Error("Finish setup for " + required.join(", "));
      if (current.active) return { ...status(), routes: [] as FixtureMatch[] };
      current.active = bindRoutes(current.app, current.values);
      try {
        const routes = advance(0, context);
        return { ...status(), routes };
      } catch (error) {
        current.active = undefined;
        throw error;
      }
    },
    dispatch(input: FixtureInput, stored?: Record<string, JsonValue>) {
      return routeFixture(active(), input, stored);
    },
    event(
      action: string,
      index: number,
      overrides?: Record<string, JsonValue>,
      stored?: Record<string, JsonValue>,
    ) {
      const app = active();
      return routeFixture(app, eventInput(app, action, index, overrides), stored);
    },
    advance,
    pair() {
      const { app } = installed();
      const companion = app.manifest.companion;
      if (!companion) throw Error("No companion is declared.");
      const grant = ++pairing;
      return {
        invoke(action: string, args: Record<string, JsonValue> = {}) {
          if (grant !== pairing) throw Error("Pairing revoked.");
          active();
          if (!companion.permissions.some((rule) => rule.actionId === action))
            throw Error("Action outside the companion grant.");
          return { action, arguments: structuredClone(args) };
        },
        revoke() {
          if (pairing === grant) pairing++;
        },
      };
    },
    remove,
    [Symbol.dispose]() {
      if (!disposed) {
        remove();
        disposed = true;
      }
    },
  };
}
