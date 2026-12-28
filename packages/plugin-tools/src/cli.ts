#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, stat, writeFile, rename, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import {
  isCallableManualTrigger,
  validCommunityAppId,
  compileCommunityAppArchive,
  communityPermissions,
} from "../generated/compiler.mjs";

const help = `stream3 plugin tools for Node 26+

stream3 init <directory> [--template starter|action|overlay|integration|media|companion|managed] [--id author.name]
stream3 doctor [directory]
stream3 check [directory]
stream3 build [directory] [output.zip]
stream3 test [directory]
stream3 coverage [directory] [--strict]
stream3 test-live <file.zip> <scenario.json>
stream3 samples [directory] [--strict]
stream3 preview [directory] [--port N]
stream3 dev [directory] [--port N]
stream3 inspect [directory|file.zip]
stream3 contract [directory|file.zip]

The default directory is the current directory. Dev reloads when files change.
Test runs guest scripts. Test-live activates installed actions in an isolated host.
Opening a preview runs browser code in a sandboxed frame.`;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
async function main() {
  const {
    positionals: [command, dir, output, ...extra],
    values: { template, id: pluginId, port, help: show, strict },
  } = parseArgs({
    allowPositionals: true,
    options: {
      template: { type: "string" },
      id: { type: "string" },
      port: { type: "string" },
      help: { type: "boolean", short: "h" },
      strict: { type: "boolean" },
    },
  });
  if (show || !command || command === "help") return console.log(help);
  const directory = dir ?? ".";
  if (
    extra.length ||
    (strict && command !== "samples" && command !== "coverage") ||
    (output && !["test-live", "build"].includes(command)) ||
    ((template !== undefined || pluginId !== undefined) && command !== "init") ||
    (port !== undefined &&
      (!["dev", "preview"].includes(command) || !/^\d+$/.test(port) || Number(port) > 65535))
  )
    throw new Error(help);
  switch (command) {
    case "init": {
      const example = template ?? "starter";
      if (
        !dir ||
        !["starter", "action", "overlay", "integration", "media", "companion", "managed"].includes(
          example,
        )
      )
        throw new Error(help);
      const id = basename(dir)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const appId = pluginId ?? "example." + id;
      if (!validCommunityAppId(appId))
        throw new Error("Choose a short lowercase identifier with --id author.name");
      await mkdir(dir);
      await cp(
        new URL(
          `../examples/${example === "managed" ? "companion" : example}`,
          import.meta.resolve("@stream3/plugin"),
        ),
        dir,
        {
          recursive: true,
          force: false,
        },
      );
      const license = await readFile(
        new URL("../LICENSE", import.meta.resolve("@stream3/plugin")),
        "utf8",
      );
      await writeFile(
        join(directory, "STREAM3-LICENSE.txt"),
        "Applies only to the original stream3 starter files and SDK code. Your own code and assets retain their own terms.\n\n" +
          license,
        { flag: "wx" },
      );
      if (example !== "overlay" && example !== "media")
        await rename(join(directory, "stream3.samples.json"), join(directory, "stream3.test.json"));
      if (example === "media") {
        const encoded = join(directory, "signal.png.base64");
        await writeFile(
          join(directory, "signal.png"),
          Buffer.from(await readFile(encoded, "utf8"), "base64"),
          { flag: "wx" },
        );
        await unlink(encoded);
      }
      const file = join(directory, "src/plugin.ts");
      let declaration = await readFile(file, "utf8");
      const templateId = "example." + (example === "managed" ? "companion" : example);
      declaration = declaration.replaceAll(templateId, appId);
      if (example === "managed") {
        const bytes = await readFile(
          new URL("./managed.mjs", import.meta.resolve("@stream3/plugin")),
        );
        await mkdir(join(directory, "companion"));
        await writeFile(join(directory, "companion/worker.mjs"), bytes, { flag: "wx" });
        const managed = {
          runtime: "node",
          entry: "companion/worker.mjs",
          version: "1.0.0",
          sha256: hash(bytes),
          capabilities: ["Read the local pairing and send one sample temperature to Live"],
          health: "companion.status",
        };
        declaration = declaration.replace(
          /("?companion"?\s*:\s*\{)/,
          "$1 managed:" + JSON.stringify(managed) + ",",
        );
        await writeFile(
          join(directory, "README.md"),
          "# Managed temperature example\n\nDeploy the action, review the bundled program and start it in Apps.\n",
        );
      }
      if (example === "integration") {
        const tests = join(directory, "stream3.test.json");
        await writeFile(tests, (await readFile(tests, "utf8")).replaceAll(templateId, appId));
      }
      await writeFile(file, declaration);
      const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
      const writeJson = (path: string, value: unknown) =>
        writeFile(join(directory, path), JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
      await writeJson("package.json", {
        name: appId,
        private: true,
        type: "module",
        scripts: {
          check: "stream3 check",
          dev: "stream3 dev",
          build: "stream3 build",
          test: "stream3 test",
          coverage: "stream3 coverage",
          typecheck: "tsc --noEmit",
        },
        devDependencies: {
          "@stream3/plugin": pkg.version,
          "@stream3/plugin-tools": pkg.version,
          typescript: "7.0.2",
        },
      });
      await writeJson("tsconfig.json", {
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: "ES2023",
          module: "ESNext",
          moduleResolution: "Bundler",
          lib: ["ES2023", "DOM", "DOM.Iterable"],
          types: [],
          allowImportingTsExtensions: true,
          verbatimModuleSyntax: true,
        },
        include: ["src/**/*.ts"],
      });
      await writeFile(join(directory, "pnpm-workspace.yaml"), "allowBuilds:\n  esbuild: false\n", {
        flag: "wx",
      });
      await writeFile(join(directory, ".gitignore"), "node_modules/\ndist/\n");
      console.log(
        "Created " +
          directory +
          " with ID " +
          appId +
          ". Install dependencies, edit src/plugin.ts and run pnpm dev.",
      );
      return;
    }
    case "doctor":
    case "check": {
      const { checked, executionReview } = await import("./check.js");
      const { app, files } = await checked(directory);
      const review = executionReview(app);
      for (const warning of review.warnings) console.warn(warning);
      if (command === "doctor") {
        const { createRequire } = await import("node:module");
        const { resolve } = await import("node:path");
        const from = createRequire(resolve(directory, "package.json"));
        const issues: string[] = [];
        for (const dep of ["typescript", "@stream3/plugin"])
          try {
            from.resolve(dep === "typescript" ? "typescript/package.json" : dep + "/schema");
          } catch {
            issues.push("Install " + dep + " in the project for editor support");
          }
        if (Number(process.versions.node.split(".")[0]) < 26)
          issues.push("Use Node.js 26 or newer");
        console.log(
          JSON.stringify(
            {
              node: process.version,
              actions: Object.keys(app.manifest.actions ?? {}),
              overlays: Object.keys(app.manifest.components ?? {}),
              issues,
            },
            null,
            2,
          ),
        );
        if (issues.length) process.exitCode = 1;
        return;
      }
      console.log(
        app.manifest.metadata.name + " passed. Checked " + files.size + " declared files.",
      );
      return;
    }
    case "build": {
      const { buildPlugin, executionReview } = await import("./check.js");
      const destination = output ?? join(directory, "dist/plugin.zip");
      const { app, bytes, passed, components } = await buildPlugin(directory, destination);
      console.log(
        JSON.stringify(
          {
            destination,
            metadata: app.manifest.metadata,
            guests: passed,
            components,
            ...executionReview(app),
            permissions: communityPermissions(app),
            bytes: bytes.length,
            sha256: hash(bytes),
          },
          null,
          2,
        ),
      );
      return;
    }
    case "samples": {
      const { triggerSamples } = await import("./trigger.js");
      const samples = triggerSamples((await (await import("./check.js")).checked(directory)).app);
      console.log(JSON.stringify(samples, null, 2));
      if (strict && samples.some((sample) => !sample.matches)) process.exitCode = 1;
      return;
    }
    case "coverage": {
      const { fixtureCoverage } = await import("./runner.js");
      const report = await fixtureCoverage(directory);
      console.log(JSON.stringify(report, null, 2));
      if (strict && report.gaps.length) process.exitCode = 1;
      return;
    }
    case "test": {
      const { testPlugin } = await import("./runner.js");
      const { passed, components } = await testPlugin(directory);
      console.log(
        `Passed ${passed} guest test(s) with mock data. Checked ${components ?? 0} overlay(s).`,
      );
      return;
    }
    case "test-live": {
      if (!dir || !output) throw Error(help);
      const archive = await stat(dir);
      const scenario = await stat(output);
      if (
        !archive.isFile() ||
        archive.size > 36 * 1024 * 1024 ||
        !scenario.isFile() ||
        scenario.size > 1024 * 1024
      )
        throw Error("Supply a ZIP up to 36 MiB and a scenario file up to 1 MiB");
      const { testLivePlugin } = await import("./live.js");
      let plan;
      try {
        plan = JSON.parse(await readFile(output, "utf8"));
      } catch {
        throw Error("Expected a JSON test scenario");
      }
      console.log(JSON.stringify(await testLivePlugin(await readFile(dir), plan), null, 2));
      return;
    }
    case "preview":
    case "dev": {
      const { previewPlugin } = await import("./preview.js");
      const server = await previewPlugin(directory, {
        port: port === undefined ? 0 : Number(port),
        dev: command === "dev",
      });
      console.log(`Local preview at ${server.url}. Press Ctrl-C to stop.`);
      process.once("SIGINT", server.close);
      process.once("SIGTERM", server.close);
      return;
    }
    case "contract":
    case "inspect": {
      const info = await stat(directory);
      if (!info.isDirectory() && (!info.isFile() || info.size > 36 * 1024 * 1024))
        throw new Error("Use a source directory or an archive up to 36 MiB");
      const bytes = info.isFile() ? await readFile(directory) : undefined;
      const { app, files } = bytes
        ? await compileCommunityAppArchive(bytes)
        : await (await import("./check.js")).checked(directory);
      if (command === "contract") {
        const actions = Object.fromEntries(
          (app.automations?.definitions ?? [])
            .filter((a) => a.triggers.some(isCallableManualTrigger))
            .map((a) => [a.id, a.argumentSchema ?? "dynamic"]),
        );
        console.log(JSON.stringify({ id: app.manifest.metadata.id, actions }, null, 2));
        return;
      }
      console.log(
        JSON.stringify(
          {
            ...(await import("./check.js")).executionReview(app),
            metadata: app.manifest.metadata,
            format: app.manifest.format,
            version: app.manifest.version,
            host: app.manifest.host,
            files: [...files.keys()].sort(),
            actions: Object.keys(app.manifest.actions ?? {}),
            components: Object.keys(app.manifest.components ?? {}),
            controls: app.manifest.controls?.map(({ id }) => id) ?? [],
            samples: Object.keys(app.samples ?? {}),
            sources: Object.keys(app.manifest.sources ?? {}),
            assets: Object.keys(app.manifest.assets ?? {}),
            templates: Object.keys(app.manifest.templates ?? {}),
            requests: app.manifest.requests?.map(({ id }) => id) ?? [],
            dependencies: app.manifest.dependencies ?? [],
            extensions: app.manifest.extensions?.map(({ id }) => id) ?? [],
            resources: app.manifest.resources,
            companion: app.manifest.companion,
            settings: app.manifest.settings?.map(({ key, type, required }) => ({
              key,
              type,
              required: required ?? false,
            })),
            permissions: communityPermissions(app),
            sha256: bytes ? hash(bytes) : undefined,
          },
          null,
          2,
        ),
      );
      return;
    }
    default:
      throw new Error(help);
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
