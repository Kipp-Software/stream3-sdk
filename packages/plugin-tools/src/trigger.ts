// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  eventSample,
  chatSample,
  resolveCommunityBindings,
  routeFixture,
  type CompiledCommunityApp,
  type JsonValue,
  type FixtureInput,
  type PluginEventFields,
} from "../generated/compiler.mjs";
import type { LiveInput } from "@stream3/plugin/isolated-contract";

// Generated event unions use optional never for fields absent from a variant.
// Accept those types while refusing a literal undefined in a serialized event.
export type FixtureFields = Record<string, JsonValue | undefined>;
function assertSuppliedFields(input: FixtureFields): asserts input is Record<string, JsonValue> {
  if (Object.values(input).includes(undefined))
    throw Error("Omit unavailable fixture fields instead of passing undefined");
}

/** Require every native event field at authoring time. Live rechecks the event on submission. */
export function exactEvent<const K extends keyof PluginEventFields>(
  event: K,
  fields: NoInfer<PluginEventFields[K]>,
): Extract<LiveInput, { mode: "exact" }> {
  return { event, mode: "exact", fields: fields as Record<string, JsonValue> };
}

export function eventInput(
  app: CompiledCommunityApp,
  action: string,
  index: number,
  overrides: Record<string, JsonValue> = {},
  mode: "sample" | "exact" = "sample",
): FixtureInput {
  const definition = app.automations?.definitions.find((item) => item.id === action);
  const trigger = definition?.triggers[index];
  if (!definition || !trigger || trigger.type !== "event")
    throw Error("Choose a declared event trigger at " + action + "[" + index + "]");
  const fields = eventSample(trigger, overrides, definition.conditions, mode);
  return {
    id: "sample",
    type: "event",
    event: trigger.event,
    source: trigger.source || String(fields.platform ?? ""),
    userId: String(fields.userId ?? fields.user_id ?? fields.chatter_user_id ?? ""),
    fields,
  };
}

export function triggerInput(
  app: CompiledCommunityApp,
  action: string,
  index: number,
  input: FixtureFields = {},
  mode: "sample" | "exact" = "sample",
): FixtureInput {
  assertSuppliedFields(input);
  const trigger = app.automations?.definitions.find((a) => a.id === action)?.triggers[index];
  if (!trigger) throw Error("Choose a declared trigger at " + action + "[" + index + "]");
  if (mode === "exact" && trigger.type !== "event")
    throw Error("Exact mode requires a declared provider event");
  const base = { id: "sample", userId: "", fields: input };
  switch (trigger.type) {
    case "event":
      return eventInput(app, action, index, input, mode);
    case "manual":
      return { ...base, type: "manual", source: "manual", event: "manual" };
    case "chat":
      return chatSample(trigger, input);
    case "timer":
      return { ...base, type: "timer", source: "timer", event: "timer" };
    case "cron":
      return {
        ...base,
        type: "timer",
        source: "timer",
        event: "cron",
        fields: {
          expression: trigger.expression,
          timezone: trigger.timezone,
          triggeredAt: "2026-01-01T00:00:00.000Z",
          ...input,
        },
      };
    default:
      throw Error(
        "Supply an installed scenario for " + trigger.type + " or test a raw step explicitly",
      );
  }
}
/** Select the intended trigger even if the same action declares another matching trigger. */
export function triggeredFields(
  app: CompiledCommunityApp,
  action: string,
  trigger: number,
  overrides?: FixtureFields,
  stored?: Record<string, JsonValue>,
  mode?: "sample" | "exact",
) {
  const candidate = triggerInput(app, action, trigger, overrides, mode);
  const [match] = routeFixture(app, candidate, stored, { action, trigger });
  if (!match) throw Error("The declared event trigger or action conditions rejected this sample.");
  return {
    input: match.input,
    trigger: { type: candidate.type, source: candidate.source, event: candidate.event },
  };
}
export function triggerSamples(app: CompiledCommunityApp) {
  const { automations } = app;
  if (!automations) return [];
  return automations.definitions.flatMap((definition) =>
    definition.triggers.flatMap<{
      action: string;
      trigger: number;
      source: string;
      event: string;
      matches: boolean;
      input?: Record<string, JsonValue>;
      reason?: string;
    }>((item, trigger) => {
      if (item.type !== "event") return [];
      const action = definition.id;
      const description = { action, trigger, source: item.source, event: item.event };
      try {
        // Catalog examples have no installation. Model a portable OBS picker as
        // native and keep unrelated steps and triggers out of the sample.
        const target = item.obsConnectionId;
        const selected = resolveCommunityBindings(
          { ...definition, triggers: [item], steps: [] },
          app.manifest.settings ?? [],
          target?.startsWith("$") ? { [target.slice(1)]: "native" } : undefined,
        );
        const sample = { ...app, automations: { ...automations, definitions: [selected] } };
        const input = eventInput(sample, action, 0);
        const matches = routeFixture(sample, input).length === 1;
        return [
          {
            ...description,
            input: input.fields,
            matches,
            ...(!matches
              ? {
                  reason:
                    item.enabled === false
                      ? "Trigger disabled."
                      : "Sample did not match. Check trigger filters and action conditions, including stored values.",
                }
              : {}),
          },
        ];
      } catch (cause) {
        return [
          {
            ...description,
            matches: false,
            reason: cause instanceof Error ? cause.message : "No native sample",
          },
        ];
      }
    }),
  );
}
