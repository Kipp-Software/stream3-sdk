// SPDX-License-Identifier: AGPL-3.0-or-later
import { project, type ProjectSnapshot } from "./project.js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Script } from "node:vm";
import { operationUsage } from "./handler.js";
import {
  communityExecution,
  compileCommunityAppArchive,
  type Source,
  encodeCommunityAppArchive,
} from "../generated/compiler.mjs";

export type Diagnostic = { file: string; line: number; column: number; message: string };
export type { Source };
export function text(files: Source["files"], name: string) {
  const value = files.get(name);
  if (typeof value !== "string") throw new Error(`Expected text source in ${name}`);
  return value;
}

/** Review the exact compiled scripts, including linked libraries. Literal
 * operations are hints, not a substitute for Live's at-dispatch checks. */
export function executionReview(app: Source["app"]) {
  const warnings: string[] = [];
  const execution = communityExecution(app);
  const definitions = new Map(app.automations?.definitions.map((a) => [a.id, a]));
  for (const entry of execution.quickjs) {
    const action = definitions.get(entry.action)!;
    const index = entry.step - 1,
      step = action.steps[index];
    if (step.type !== "script") throw Error("Check the compiled script location");
    const grants = new Set(entry.operations);
    const { seen, dynamic } = operationUsage(step.source, grants);
    const where = action.id + " step " + (index + 1);
    for (const id of seen)
      if (!grants.has(id))
        warnings.push(
          where +
            " includes shared code referencing " +
            id +
            " without a declared operation grant. Live rejects this call if reached.",
        );
    if (dynamic)
      warnings.push(where + " chooses operations dynamically. Review each allowed operation.");
    else
      for (const id of grants)
        if (!seen.has(id))
          warnings.push(
            where + " grants " + id + " with no direct literal call. Remove this grant if unused.",
          );
  }
  return { execution, warnings };
}

export async function checkPlugin(
  directory: string,
  compile = project(directory),
): Promise<ProjectSnapshot> {
  const input = await compile();
  const diagnostics = input.diagnostics;

  for (const component of Object.values(input.app.manifest.components ?? {})) {
    if (!("entry" in component)) continue;
    const scripts: [string, string, number][] = [];
    if (component.script) scripts.push([component.script, text(input.files, component.script), 0]);
    const html = text(input.files, component.entry);
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (/\btype\s*=\s*["']application\/(?:ld\+)?json/i.test(match[1])) continue;
      scripts.push([
        component.entry,
        match[2],
        html.slice(0, match.index + match[1].length + 8).split("\n").length - 1,
      ]);
    }
    for (const [file, source, offset] of scripts) {
      try {
        new Script(source, { filename: file, lineOffset: offset });
      } catch (cause) {
        const error = cause as Error;
        const [location, , pointer] = error.stack?.split("\n") ?? [];
        diagnostics.push({
          file,
          line: Number(location?.split(":").at(-1)) || 1,
          column: Math.max(1, (pointer?.indexOf("^") ?? 0) + 1),
          message: error.message,
        });
      }
    }
  }
  return { ...input, diagnostics };
}

export async function checked(
  directory: string,
  compile = project(directory),
): Promise<ProjectSnapshot> {
  const input = await checkPlugin(directory, compile);
  const { diagnostics } = input;
  if (diagnostics.length)
    throw new Error(
      diagnostics
        .map(({ file, line, column, message }) => `${file}:${line}:${column} ${message}`)
        .join("\n"),
    );
  return input;
}

export async function buildPlugin(
  directory: string,
  destination = join(directory, "dist", "plugin.zip"),
) {
  if (!destination.endsWith(".zip")) throw Error("Choose a .zip destination");
  const input = await checked(directory);
  const { testCheckedPlugin } = await import("./runner.js");
  const { passed, components } = await testCheckedPlugin(directory, input);
  const bytes = encodeCommunityAppArchive(input);
  await compileCommunityAppArchive(bytes);
  await mkdir(dirname(destination), { recursive: true });
  // Maps remain local to the author. Source and test data stay out of the ZIP.
  const output = join(directory, "dist", "maps");
  if (input.maps.size) await mkdir(output, { recursive: true });
  for (const [name, text] of input.maps) {
    await mkdir(dirname(join(output, name)), { recursive: true });
    await writeFile(join(output, name), text);
  }
  const { writeFile: save, rename, rm } = await import("node:fs/promises");
  const tmp = destination + "." + crypto.randomUUID() + ".tmp";
  try {
    await save(tmp, bytes, { flag: "wx" });
    await rename(tmp, destination);
  } finally {
    await rm(tmp, { force: true });
  }
  return { app: input.app, bytes, passed, components };
}
