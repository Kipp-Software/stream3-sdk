// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { actionSubmission } from "./actions.js";
import type {
  ActionSubmission,
  DeveloperAction,
  DeveloperMethods,
  JsonValue,
} from "./contracts/developer-types.js";
import { encodeJson } from "./contracts/developer-json.js";
import type { RequestOptions } from "./client.js";
export type { DeveloperAction } from "./contracts/developer-types.js";
type Json = null | string | number | boolean | readonly Json[] | { readonly [key: string]: Json };
type Scalar = { string: string; number: number; boolean: boolean; json: Json };
type Field = {
  [K in keyof Scalar]: { type: K } & (
    | { required: true; default?: never }
    | { required?: false; default?: Scalar[K] }
  );
}[keyof Scalar];
type Schema = Readonly<Record<string, Field>>;
export type AppContract = Readonly<{
  id: string;
  exclusive?: boolean;
  actions: Readonly<Record<string, Schema | "dynamic">>;
}>;
type Inputs<S> = S extends Schema
  ? {
      [K in keyof S as S[K] extends { required: true } ? K : never]: Scalar[S[K]["type"]];
    } & {
      [K in keyof S as S[K] extends { required: true } ? never : K]?: Scalar[S[K]["type"]];
    }
  : Readonly<Record<string, Json>>;
type Args<S> = keyof S extends never
  ? []
  : {} extends Inputs<S>
    ? [args?: Inputs<S>]
    : [args: Inputs<S>];
type Receipt = DeveloperMethods["actions.run"]["output"];
export type ConnectedApp<C extends AppContract> = {
  readonly ids: { readonly [K in keyof C["actions"]]: string };
  readonly submissions: {
    readonly [K in keyof C["actions"]]: (...args: Args<C["actions"][K]>) => ActionSubmission;
  };
  readonly actions: {
    readonly [K in keyof C["actions"]]: (...args: Args<C["actions"][K]>) => Promise<Receipt>;
  };
};
export function defineAppContract<const C extends AppContract>(contract: C): C {
  return contract;
}
function validate(schema: Schema | "dynamic", raw: unknown) {
  const values: Record<string, JsonValue> = JSON.parse(encodeJson(raw));
  if (!values || Array.isArray(values) || typeof values !== "object")
    throw Error("Supply an object of action arguments");
  if (schema === "dynamic") return values;
  for (const key of Object.keys(values))
    if (!Object.hasOwn(schema, key)) throw Error("Unknown action argument " + key);
  for (const [key, field] of Object.entries(schema)) {
    if (!Object.hasOwn(values, key)) {
      if (field.required) throw Error("Missing required action argument " + key);
    } else if (field.type !== "json" && typeof values[key] !== field.type)
      throw Error("Action argument " + key + " must be " + field.type);
  }
  return values;
}
/** Resolve only the caller's granted actions. A rename does not change their package keys. */
export function pairedApps(
  list: (options?: RequestOptions) => Promise<{ actions: DeveloperAction[] }>,
  run: (submission: ActionSubmission) => Promise<Receipt>,
) {
  return {
    async connect<const C extends AppContract>(
      contract: C,
      options?: RequestOptions,
    ): Promise<ConnectedApp<C>> {
      const { actions } = await list(options);
      if (contract.exclusive && actions.length !== Object.keys(contract.actions).length)
        throw Error("Expected exactly the selected app actions");
      const ids: Record<string, string> = Object.create(null);
      const submissions: Record<string, (args?: unknown) => ActionSubmission> = Object.create(null);
      const calls: Record<string, (args?: unknown) => Promise<Receipt>> = Object.create(null);
      for (const [key, fields] of Object.entries(contract.actions)) {
        const matches = actions.filter(
          (row) => row.appId === contract.id && row.key === key && row.enabled,
        );
        if (matches.length !== 1)
          throw Error("Enable and grant exactly one " + contract.id + " action for " + key);
        const { id, argumentSchema: schema } = matches[0]!;
        if (
          fields === "dynamic"
            ? schema !== undefined
            : Object.keys(schema ?? {}).length !== Object.keys(fields).length ||
              Object.entries(fields).some(([name, field]) => {
                const saved = schema?.[name];
                return !saved || saved.type !== field.type || !!saved.required !== !!field.required;
              })
        )
          throw Error(
            "Installed action arguments changed for " + key + ". Refresh your app contract.",
          );
        ids[key] = id;
        const build = (args: unknown = {}) => actionSubmission(id, validate(fields, args));
        submissions[key] = build;
        calls[key] = async (args) => run(build(args));
      }
      return {
        ids: Object.freeze(ids),
        submissions: Object.freeze(submissions),
        actions: Object.freeze(calls),
      } as ConnectedApp<C>;
    },
  };
}
