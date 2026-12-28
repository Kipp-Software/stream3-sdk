// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { execFileSync } from "node:child_process";
import { chmodSync, rmSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageNames, workspaceVersion } from "./package-version.ts";

const name = process.argv[2];
if (!name || !packageNames.some((target) => name === target))
  throw new Error("Expected sdk, plugin or plugin-tools");
const root = resolve(import.meta.dirname, "..");
workspaceVersion(root);
const cwd = resolve(root, "packages", name);
rmSync(resolve(cwd, "dist"), { recursive: true, force: true });
execFileSync(
  process.execPath,
  [resolve(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.build.json"],
  { cwd, stdio: "inherit" },
);
if (name === "plugin-tools") chmodSync(resolve(cwd, "dist/cli.js"), 0o755);
if (name === "plugin") {
  const { build } = await import("esbuild");
  const sdk = resolve(root, "packages/sdk");
  await build({
    entryPoints: [resolve(sdk, "examples/managed.mjs")],
    outfile: resolve(cwd, "dist/managed.mjs"),
    alias: {
      "@stream3/sdk/companion": resolve(sdk, "src/companion.ts"),
      "@stream3/sdk": resolve(sdk, "src/index.ts"),
    },
    banner: { js: "/*\n" + readFileSync(resolve(sdk, "LICENSE"), "utf8") + "\n*/" },
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node26",
  });
}
