// SPDX-License-Identifier: AGPL-3.0-or-later
import ts from "typescript-language-service";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { resolve, relative, sep, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { invocation, operationGrants } from "@stream3/plugin/action-bridge";
import {
  loadCommunityApp,
  communitySettingDefaults,
  webhookRoutes,
} from "../generated/compiler.mjs";
import { handlerFile } from "./diagnostics.js";
import { handlerSource, validateModule, validateContinuation } from "./handler.js";
import { declaration } from "./declaration.js";
import type { Diagnostic } from "./check.js";

const runtime = fileURLToPath(new URL("./", import.meta.resolve("@stream3/plugin")));
// ZIP entries must be declared. Keep the notice with the generated code, after mapped lines.
const license = readFileSync(new URL("../LICENSE", import.meta.resolve("@stream3/plugin")), "utf8");
const notice = `
/*! Applies only to bundled stream3 SDK code and original example content.

${license.trimEnd()}
*/
`;
const helpers = new Set([
  "resources",
  "data",
  "viewers",
  "audience",
  "economy",
  "games",
  "queues",
  "scheduling",
  "sync",
  "moderation",
  "chat",
  "media",
  "storage",
  "assets",
]);
const inside = (root: string, path: string) => path.startsWith(root + sep);
const diagnostic = (item: ts.Diagnostic, root: string): Diagnostic => {
  const pos = item.file?.getLineAndCharacterOfPosition(item.start ?? 0);
  return {
    file: item.file ? relative(root, item.file.fileName) : "src/plugin.ts",
    line: (pos?.line ?? 0) + 1,
    column: (pos?.character ?? 0) + 1,
    message: ts.flattenDiagnosticMessageText(item.messageText, "\n"),
  };
};
type BuildEntry = {
  path: string;
  source: string;
  overlay: boolean;
  suffix: string;
  origin: string;
};
async function bundle(
  root: string,
  entry: BuildEntry,
  files: Map<string, string>,
  maps: Map<string, string>,
  program: ts.Program,
  diagnostics: Diagnostic[],
) {
  const sources = resolve(root, "src");
  const result = await build({
    stdin: { contents: entry.source, sourcefile: entry.origin, resolveDir: sources, loader: "ts" },
    outfile: resolve(root, "dist", "maps", entry.path),
    absWorkingDir: root,
    platform: "neutral",
    target: "es2023",
    bundle: true,
    format: "iife",
    minifyWhitespace: true,
    globalName: entry.overlay ? undefined : "__handler",
    legalComments: "none",
    sourcemap: "external",
    write: false,
    logLevel: "silent",
    charset: "utf8",
    treeShaking: true,
    tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: false } },
    plugins: [
      {
        name: "stream3-modules",
        setup(b) {
          b.onLoad({ filter: /\.ts$/ }, (args) => {
            const module = program.getSourceFile(args.path);
            if (!module) throw Error("Missing local TypeScript module: " + args.path);
            validateModule(root, module, program.getTypeChecker(), entry.overlay, diagnostics);
            return { contents: module.text, loader: "ts" };
          });
          b.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind !== "import-statement")
              throw Error("Use static imports in isolated handlers and overlays.");
            if (args.path.startsWith("@stream3/plugin/")) {
              const part = args.path.slice("@stream3/plugin/".length);
              if (!helpers.has(part) && !(entry.overlay && part === "overlays"))
                throw Error(
                  "Use a pure plugin helper or a local TypeScript module. External libraries belong in a companion.",
                );
              return { path: join(runtime, (part === "overlays" ? "browser" : part) + ".js") };
            }
            if (!args.path.startsWith("."))
              throw Error(
                "Plugins cannot import " +
                  args.path +
                  ". Use an approved operation or a companion.",
              );
            if (args.importer.startsWith(runtime)) return { path: resolve(runtime, args.path) };
            const candidate = resolve(args.resolveDir, args.path.replace(/\.js$/, ".ts"));
            if (
              !candidate.endsWith(".ts") ||
              !inside(sources, candidate) ||
              realpathSync(candidate) !== candidate
            )
              throw Error("Use regular TypeScript modules inside src");
            return { path: candidate };
          });
        },
      },
    ],
  });
  for (const f of result.outputFiles) {
    if (f.path.endsWith(".map")) maps.set(entry.path + ".map", f.text);
    else files.set(entry.path, f.text + entry.suffix + notice);
  }
}
function sourceFiles(root: string) {
  const src = join(root, "src");
  if (realpathSync(src) !== src) throw Error("Use a regular src folder");
  let bytes = 0;
  const files: string[] = [];
  for (const d of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (d.isSymbolicLink()) throw Error("Use regular source files");
    if (!d.isFile() || !d.name.endsWith(".ts")) continue;
    const name = join(d.parentPath, d.name);
    bytes += statSync(name).size;
    if (bytes > 8 * 1024 * 1024 || files.length >= 512)
      throw Error("Limit a plugin to 512 TypeScript files and 8 MiB of source");
    files.push(name);
  }
  return files;
}
const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: [],
  noEmit: true,
  strict: true,
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  verbatimModuleSyntax: true,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  paths: {
    "@stream3/plugin": [join(runtime, "index.d.ts")],
    "@stream3/plugin/overlays": [join(runtime, "browser.d.ts")],
    "@stream3/plugin/*": [join(runtime, "*.d.ts")],
  },
};
// Rebuilding the program discards the type checker used to inspect action handlers.
// Compare the roots and their resolved dependencies, even when saves are batched.
function sameSources(program: ts.Program, roots: readonly string[]) {
  const previous = program.getRootFileNames();
  return (
    roots.length === previous.length &&
    roots.every((path, i) => path === previous[i]) &&
    program.getSourceFiles().every((file) => ts.sys.readFile(file.fileName) === file.text)
  );
}

export type ProjectSnapshot = Awaited<ReturnType<typeof loadCommunityApp>> & {
  maps: Map<string, string>;
  diagnostics: Diagnostic[];
  /** Native event actions always receive a routed, schema-checked fixture. */
  eventActions: ReadonlySet<string>;
};
/** Each editor owns its program. Independent builds share no project state. */
export function project(directory: string): () => Promise<ProjectSnapshot> {
  const root = realpathSync(directory);
  const host = ts.createIncrementalCompilerHost(options);
  let previous: ts.SemanticDiagnosticsBuilderProgram | undefined;
  return async function compile() {
    const entry = join(root, "src", "plugin.ts");
    if (!ts.sys.fileExists(entry))
      throw Error("Missing src/plugin.ts. Create a project with stream3 init.");
    const roots = sourceFiles(root);
    const builder =
      previous && sameSources(previous.getProgram(), roots)
        ? previous
        : ts.createSemanticDiagnosticsBuilderProgram(roots, options, host, previous);
    const program = builder.getProgram();
    const file = program.getSourceFile(entry)!;
    const diagnostics = [...builder.getSyntacticDiagnostics(), ...builder.getSemanticDiagnostics()]
      .slice(0, 100)
      .map((d) => diagnostic(d, root));
    previous = diagnostics.length ? undefined : builder;
    if (diagnostics.length)
      throw Error(
        diagnostics.map((d) => d.file + ":" + d.line + ":" + d.column + " " + d.message).join("\n"),
      );
    const { manifest, actions } = declaration(file);
    const routes = await webhookRoutes(manifest);
    const files = new Map<string, string>(),
      maps = new Map<string, string>();
    const tasks: BuildEntry[] = [];
    const eventActions = new Set<string>();
    for (const [id, action] of Object.entries(actions)) {
      const definition = "actions/" + id + ".json";
      manifest.actions![id] = definition;
      const steps = action.steps.map((step, i) => {
        if (step.type !== "script") return step;
        const { handler, ...rest } = step;
        if (!handler?.expression) throw Error(id + " step " + (i + 1) + " needs a handler");
        if (
          handler.highLevel &&
          action.triggers.length === 1 &&
          action.triggers[0].type === "event"
        )
          eventActions.add(id);
        validateContinuation(root, handler, program.getTypeChecker(), diagnostics);
        const path = handlerFile(id, i);
        tasks.push({
          source: handlerSource(
            root,
            file,
            handler.expression,
            program.getTypeChecker(),
            handler.highLevel
              ? operationGrants(handler.highLevel.permissions)
              : rest.capabilities.operations,
            rest.capabilities.operations,
            diagnostics,
          ),
          path,
          overlay: false,
          origin: "plugin.ts",
          suffix: invocation(
            communitySettingDefaults,
            handler.highLevel,
            manifest.metadata.id,
            manifest.settings ?? [],
            routes,
            manifest.resources?.currencies,
          ),
        });
        return { ...rest, sourceFile: path, ...(handler.highLevel && { typedTrigger: true }) };
      });
      files.set(definition, JSON.stringify({ ...action, steps }, null, 2) + "\n");
    }
    for (const [name, c] of Object.entries(manifest.components ?? {})) {
      if (!("entry" in c) || !c.script?.endsWith(".ts")) continue;
      const filename = resolve(root, c.script);
      if (!roots.includes(filename)) throw Error("Declare an overlay module inside src");
      const path = "overlay-" + name + ".js";
      tasks.push({
        source:
          "import " +
          JSON.stringify("./" + relative(join(root, "src"), filename).split(sep).join("/")) +
          ";",
        path,
        overlay: true,
        origin: "plugin.ts",
        suffix: "",
      });
      c.script = path;
    }
    files.set("stream3.app.json", JSON.stringify(manifest, null, 2) + "\n");
    for (let i = 0; i < tasks.length; i += 4)
      await Promise.all(
        tasks.slice(i, i + 4).map((t) => bundle(root, t, files, maps, program, diagnostics)),
      );
    const result = await loadCommunityApp(root, files);
    return { ...result, maps, diagnostics, eventActions };
  };
}
