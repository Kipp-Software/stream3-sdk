// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateFixtureVariable } from "../generated/compiler.mjs";
import type { GuestContext } from "@stream3/plugin/guest";
import type { VariableGrant } from "@stream3/plugin/permissions";

export function checkVariable(
  variables: readonly VariableGrant[],
  method: "get" | "set" | "delete" | "increment",
  scope: string,
  key: string,
  value?: unknown,
) {
  const access = method === "get" ? "read" : "write";
  validateFixtureVariable(method, { scope, key, value });
  if (
    !variables.some(
      (rule) => rule[access] && rule.scope === scope && key.startsWith(rule.keyPrefix),
    )
  )
    throw new Error("Variable is outside this script's declared grants");
}

export function checkVariableCommit(
  variables: readonly VariableGrant[],
  changes: Parameters<GuestContext["variables"]["commit"]>[0],
) {
  const seen = new Set<string>();
  if (!Array.isArray(changes) || !changes.length || changes.length > 64)
    throw new Error("Choose 1 to 64 saved viewer changes");
  for (const row of changes) {
    const id = JSON.stringify([row.scope, row.key]);
    if (
      !row.scope.startsWith("viewer:") ||
      !row.key ||
      !Object.hasOwn(row, "value") ||
      seen.has(id) ||
      !(
        row.revision === null ||
        (typeof row.revision === "string" && row.revision.length > 0 && row.revision.length <= 64)
      ) ||
      !variables.some(
        (rule) =>
          rule.read && rule.write && rule.scope === row.scope && row.key.startsWith(rule.keyPrefix),
      )
    )
      throw new Error("Expected a unique, reviewed viewer key and revision");
    validateFixtureVariable("set", row);
    seen.add(id);
  }
}
