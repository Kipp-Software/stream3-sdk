// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Pack the authoring dependency before its consumer.
export const packageNames = ["sdk", "plugin", "plugin-tools"] as const;
export type PackageName = (typeof packageNames)[number];

// Compare the beta suffix numerically so beta10 follows beta9.
export function versionParts(version: string) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta(0|[1-9]\d*))?$/.exec(version);
  if (!match) throw new Error("Unsupported package version: " + version);
  return match.slice(1).map((n) => (n === undefined ? Infinity : BigInt(n)));
}

export function sharedVersion(versions: readonly string[]) {
  const version = versions[0];
  if (typeof version !== "string" || versions.some((value) => value !== version))
    throw new Error("Package versions must match. Found " + versions.join(", "));
  versionParts(version);
  return version;
}

export function workspaceVersion(root: string) {
  const version = (name: string) =>
    JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8")).version;
  return sharedVersion(packageNames.map(version));
}
