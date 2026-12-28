// SPDX-License-Identifier: AGPL-3.0-or-later
import type {
  DeveloperConnectionOperationId,
  OperationInputs as DeveloperOperationInputs,
  OperationOutputs as DeveloperOperationOutputs,
} from "@stream3/plugin/guest";
import type { GuestContext, GuestResult } from "@stream3/plugin/guest";
import type { FixtureFields } from "./trigger.js";
import {
  type CommunityAppManifest,
  type JsonValue,
  validateScriptResult,
} from "../generated/compiler.mjs";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { resolve } from "node:path";

type Reply<Result> = { result: Result; error?: never } | { error: string; result?: never };
type OperationCall = {
  [K in keyof DeveloperOperationInputs]: {
    method: "operations.invoke";
    input: {
      operation: K;
      input: DeveloperOperationInputs[K];
    } & (K extends DeveloperConnectionOperationId
      ? { connectionId: string }
      : { connectionId?: never });
  } & Reply<DeveloperOperationOutputs[K]>;
}[keyof DeveloperOperationInputs];
type Variable = { scope: string; key: string };
type VariableInputs = {
  get: Variable;
  set: Variable & { value: JsonValue };
  delete: Variable;
  increment: Variable & { value: number };
  commit: { changes: Parameters<GuestContext["variables"]["commit"]>[0] };
};
type VariableCall = {
  [K in keyof VariableInputs]: {
    method: `variables.${K}`;
    input: VariableInputs[K];
  } & Reply<Awaited<ReturnType<GuestContext["variables"][K]>>>;
}[keyof VariableInputs];
/** Each mock is paired with the operation's exact input, connection and response. */
export type FixtureCall =
  | OperationCall
  | VariableCall
  | ({ method: "log"; input: { message: string } } & Reply<{ message: string }>);

export type PluginFixtures = {
  components?: Record<
    string,
    { data?: Record<string, JsonValue>; properties?: Record<string, string | number | boolean> }
  >;
  tests?: {
    action: string;
    mode?: "step" | "sample" | "exact";
    trigger?: number;
    deliveryId?: string;
    /** Fixture-only guest clock and ordered Math.random draws. */
    clock?: { now: number; random?: number[] };
    stored?: Record<string, JsonValue>;
    step?: number;
    bindings?: Record<string, string>;
    input?: FixtureFields;
    arguments?: Record<string, JsonValue>;
    companion?: { installationId: string; actionId: string };
    locals?: Record<string, JsonValue>;
    results?: Record<string, JsonValue>;
    calls?: FixtureCall[];
    expect: GuestResult;
  }[];
};

function object(
  value: unknown,
  where: string,
  fields?: string[],
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Expected an object at ${where}`);
  if (!fields) return;
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) throw new Error(`Unknown field ${where}.${key}`);
  }
}

function validateFixtures(
  value: unknown,
  manifest: CommunityAppManifest,
): asserts value is PluginFixtures {
  object(value, "root", ["components", "tests"]);
  if (value.components !== undefined) {
    object(value.components, "components", Object.keys(manifest.components ?? {}));
    for (const [id, component] of Object.entries(value.components)) {
      const path = "components." + id;
      object(component, path, ["data", "properties"]);
      if (component.data !== undefined) {
        const inputs = Object.keys(manifest.components![id].inputs ?? {});
        object(component.data, path + ".data", inputs);
        for (const key of inputs) {
          if (!Object.hasOwn(component.data, key))
            throw new Error(`Missing input ${path}.data.${key}`);
        }
      }
      if (component.properties !== undefined) object(component.properties, path + ".properties");
    }
  }
  if (value.tests === undefined) return;
  if (!Array.isArray(value.tests) || value.tests.length > 100)
    throw new Error("Expected up to 100 guest tests");
  const context = ["input", "arguments", "locals", "results", "stored"];
  for (const [i, test] of value.tests.entries()) {
    const path = `tests[${i}]`;
    object(test, path, [
      "action",
      "step",
      "bindings",
      "mode",
      "trigger",
      "companion",
      "deliveryId",
      "clock",
      ...context,
      "calls",
      "expect",
    ]);
    if (
      test.deliveryId !== undefined &&
      (typeof test.deliveryId !== "string" || !test.deliveryId || test.deliveryId.length > 64)
    )
      throw Error("Supply a short deliveryId");
    if (test.clock !== undefined) {
      object(test.clock, path + ".clock", ["now", "random"]);
      const { now, random } = test.clock;
      if (typeof now !== "number" || !Number.isInteger(now) || now < 0 || now > 8640000000000000)
        throw Error("Expected a valid Unix timestamp in milliseconds at " + path + ".clock.now");
      if (
        random !== undefined &&
        (!Array.isArray(random) ||
          random.length > 1024 ||
          random.some((value) => typeof value !== "number" || !(value >= 0 && value < 1)))
      )
        throw Error(
          "Supply up to 1024 random draws from 0 inclusive to 1 exclusive at " +
            path +
            ".clock.random",
        );
    }
    if (test.companion !== undefined) {
      object(test.companion, path + ".companion", ["installationId", "actionId"]);
      for (const id of [test.companion.actionId, test.companion.installationId])
        if (typeof id !== "string" || !id.trim() || id.length > 100)
          throw new Error("Expected paired action and installation IDs at " + path);
    }
    if (test.bindings !== undefined) {
      object(
        test.bindings,
        path + ".bindings",
        (manifest.settings ?? [])
          .filter(
            (f) =>
              f.type === "account" ||
              f.type === "text" ||
              f.type === "scene" ||
              f.type === "connection",
          )
          .map((f) => f.key),
      );
      for (const value of Object.values(test.bindings))
        if (typeof value !== "string" || !value.trim())
          throw new Error("Expected a non-empty fixture binding at " + path);
    }
    if (typeof test.action !== "string" || !Object.hasOwn(manifest.actions ?? {}, test.action))
      throw new Error(`Choose a declared action at ${path}.action`);
    if (
      test.step !== undefined &&
      (typeof test.step !== "number" || !Number.isInteger(test.step) || test.step < 0)
    )
      throw new Error(`Expected a zero-based step number at ${path}.step`);
    if (test.mode === "step" && (test.trigger !== undefined || test.stored !== undefined))
      throw Error(`Step fixtures cannot select a trigger or stored state at ${path}.mode`);
    if (
      test.mode !== undefined &&
      test.mode !== "step" &&
      test.mode !== "sample" &&
      test.mode !== "exact"
    )
      throw Error(`Choose sample, exact or step at ${path}.mode`);
    if (
      test.trigger !== undefined &&
      (typeof test.trigger !== "number" || !Number.isInteger(test.trigger) || test.trigger < 0)
    )
      throw new Error(`Expected a zero-based trigger index at ${path}.trigger`);
    for (const key of context) if (test[key] !== undefined) object(test[key], path + "." + key);
    object(test.expect, path + ".expect", ["type", "output"]);
    try {
      validateScriptResult(test.expect);
    } catch {
      throw Error("Invalid guest output at " + path + ".expect");
    }
    if (test.calls === undefined) continue;
    if (!Array.isArray(test.calls) || test.calls.length > 32)
      throw new Error(`Expected up to 32 mock calls at ${path}.calls`);
    for (const [j, call] of test.calls.entries()) {
      const where = `${path}.calls[${j}]`;
      object(call, where, ["method", "input", "result", "error"]);
      if (typeof call.method !== "string") throw new Error(`Expected a method at ${where}.method`);
      object(call.input, where + ".input");
      if (Object.hasOwn(call, "error") === Object.hasOwn(call, "result"))
        throw new Error(`Specify exactly one of result or error at ${where}`);
      if (Object.hasOwn(call, "error")) {
        if (typeof call.error !== "string" || !call.error.trim() || call.error.length > 2000)
          throw new Error(`Expected non-empty text up to 2000 characters at ${where}.error`);
      } else {
        const name = where + ".result";
        const result = call.result;
        object(result, name);
        switch (call.method) {
          case "operations.invoke":
            // The resolved step and its manifest own projection and permission checks.
            break;
          case "log":
            object(result, name, ["message"]);
            if (typeof result.message !== "string" || result.message !== call.input.message)
              throw Error("Expected logged message at " + name);
            break;
          case "variables.get":
            object(result, name, ["exists", "value"]);
            if (
              typeof result.exists !== "boolean" ||
              !Object.hasOwn(result, "value") ||
              (!result.exists && result.value !== null)
            )
              throw Error("Include exists and value, using null for a missing variable at " + name);
            break;
          case "variables.set":
          case "variables.increment":
          case "variables.delete":
            object(result, name, ["ok"]);
            if (result.ok !== true)
              throw Error("Expected a successful variable receipt at " + name);
            break;
          case "variables.commit": {
            object(result, name, ["applied", "conflicts"]);
            const changes = Array.isArray(call.input.changes) ? call.input.changes.length : 0;
            if (
              !Array.isArray(result.conflicts) ||
              result.conflicts.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= changes) ||
              new Set(result.conflicts).size !== result.conflicts.length ||
              result.applied !== (result.conflicts.length ? 0 : changes)
            )
              throw Error("Expected a valid commit receipt at " + name);
            break;
          }
          default:
            throw Error("Unknown guest method at " + where + ".method");
        }
      }
    }
  }
}

export async function fixtures(
  directory: string,
  manifest: CommunityAppManifest,
): Promise<PluginFixtures> {
  const file = await open(
    resolve(directory, "stream3.test.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!file) return {};
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 262144)
      throw new Error("Use a regular stream3.test.json file up to 256 KiB");
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(buffer);
    if (bytesRead !== stat.size) throw new Error("File changed while reading");
    const value: unknown = JSON.parse(buffer.toString("utf8", 0, bytesRead));
    validateFixtures(value, manifest);
    return value;
  } catch (error) {
    throw new Error(
      "stream3.test.json: " + (error instanceof Error ? error.message : String(error)),
    );
  } finally {
    await file.close();
  }
}
