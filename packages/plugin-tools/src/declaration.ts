// SPDX-License-Identifier: AGPL-3.0-or-later
import ts from "typescript-language-service";
import { actionGrants, audienceBindings, settingFields } from "@stream3/plugin/action-bridge";
import { earning, minutes } from "@stream3/plugin/loyalty";
import { setting } from "@stream3/plugin/settings";
import { customEvent, event } from "@stream3/plugin/events";
import {
  twitch,
  youtube,
  kick,
  streamlabsDesktop,
  joystickTV,
  vTubeStudio,
  meldStudio,
  voicemod,
  speakerBot,
} from "@stream3/plugin/providers";
import {
  isNativeContinuation,
  type CommunityActionSource,
  type CommunityAppManifest,
} from "../generated/compiler.mjs";
import { result, type PluginDefinition, type ActionOptions } from "@stream3/plugin/actions";
import type { ImmutableGuestValue } from "@stream3/plugin/guest";
import type { OperationGrant, VariableGrant } from "@stream3/plugin/permissions";

export type Handler = {
  expression: ts.Expression;
  highLevel?: ActionOptions;
  declaration?: ts.Expression;
};
const actionKeys = {
  name: true,
  queue: true,
  queuePriority: true,
  group: true,
  favorite: true,
  trigger: true,
  triggers: true,
  conditions: true,
  conditionMatch: true,
  cooldownSeconds: true,
  userCooldownSeconds: true,
  output: true,
  result: true,
  permissions: true,
  variables: true,
  arguments: true,
  inputFields: true,
  requests: true,
  collections: true,
  currencies: true,
  audience: true,
  settings: true,
  comment: true,
  onContinue: true,
} satisfies Record<keyof ActionOptions, true>;
type CodeStep = {
  type: "script";
  handler: Handler;
  capabilities: { operations: OperationGrant[]; variables: VariableGrant[] };
  output?: string;
};
type Plan = Omit<CommunityActionSource, "steps" | "triggers"> & {
  triggers: readonly NonNullable<ActionOptions["trigger"]>[];
  steps: (
    | CodeStep
    | ImmutableGuestValue<Exclude<CommunityActionSource["steps"][number], { type: "script" }>>
  )[];
};
type Declaration = PluginDefinition & { actions?: Record<string, Plan> };
function action(
  options: ActionOptions,
  expression: ts.Expression,
  declaration: ts.Expression,
): Plan {
  const {
    name,
    queue = "default",
    trigger,
    triggers,
    conditions = [],
    cooldownSeconds = 0,
    userCooldownSeconds = 0,
    output = "result",
    variables = [],
  } = options;
  return {
    name,
    queue,
    triggers: triggers ? [...triggers] : [trigger ?? { type: "manual" }],
    conditions: [...conditions],
    cooldownSeconds,
    userCooldownSeconds,
    ...(options.arguments &&
      options.arguments !== "dynamic" && { argumentSchema: options.arguments }),
    ...(options.group !== undefined && { group: options.group }),
    ...(options.favorite !== undefined && { favorite: options.favorite }),
    ...(options.queuePriority !== undefined && { queuePriority: options.queuePriority }),
    ...(options.conditionMatch !== undefined && { conditionMatch: options.conditionMatch }),
    steps: [
      {
        type: "script",
        handler: { expression, highLevel: options, declaration },
        capabilities: { variables: [...variables], operations: [] },
        ...(output !== null && { output }),
        ...(options.comment !== undefined && { comment: options.comment }),
      },
      ...(options.onContinue ? [options.onContinue] : []),
    ],
  };
}
const catalogs: Record<string, Record<string, unknown>> = {
  twitch,
  youtube,
  kick,
  streamlabsDesktop,
  joystickTV,
  vTubeStudio,
  meldStudio,
  voicemod,
  speakerBot,
};
type Literal = Record<string, unknown>;
/** Only inspect data literals and constructors. No project code runs on the authoring machine. */
export function declaration(file: ts.SourceFile) {
  const constants = new Map<string, ts.Expression>();
  const imports = new Map<string, string>();

  let root: ts.Expression | undefined;
  function fail(node: ts.Node, reason: string): never {
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
    throw Error("src/plugin.ts:" + (line + 1) + ":" + (character + 1) + " " + reason);
  }
  for (const node of file.statements) {
    if (ts.isImportDeclaration(node)) {
      const spec = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : "";
      const bindings = node.importClause?.namedBindings;
      if (spec === "@stream3/plugin" || spec.startsWith("@stream3/plugin/")) {
        if (bindings && ts.isNamedImports(bindings))
          for (const e of bindings.elements)
            imports.set(e.name.text, e.propertyName?.text ?? e.name.text);
      }
      continue;
    }
    if (ts.isExportAssignment(node) && !node.isExportEquals) {
      root = node.expression;
      continue;
    }
    if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of node.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer)
          fail(d, "Use named constants in the plugin declaration");
        constants.set(d.name.text, d.initializer);
      }
      continue;
    }
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node)
    ) {
      continue;
    }
    if (!ts.isEmptyStatement(node))
      fail(
        node,
        "Use a static plugin declaration. Put application logic in handlers or local modules.",
      );
  }
  if (!root) throw Error("Export the plugin as default from src/plugin.ts");
  const seen = new Set<ts.Node>();
  const plugins = new Map<unknown, ts.CallExpression>();
  const owners = new Map<Handler, ts.CallExpression>();
  const definitions = new Map<ts.CallExpression, Literal>();

  function read(n: ts.Expression): unknown {
    if (seen.has(n)) fail(n, "Cyclic plugin declaration");
    seen.add(n);
    try {
      return evaluate(n);
    } finally {
      seen.delete(n);
    }
  }
  function readPlugin(receiver: ts.Expression) {
    const plugin = read(receiver);
    const origin = plugins.get(plugin);
    if (!origin) fail(receiver, "Use an instance returned by definePlugin");
    return { plugin: plugin as Literal, origin };
  }
  function readAction(owner: ts.Expression, first: ts.Expression, second: ts.Expression) {
    const options = read(first) as ActionOptions;
    if (!options || typeof options !== "object" || Array.isArray(options))
      fail(first, "Expected action options");
    if (Object.hasOwn(options, "enabled"))
      fail(first, "Set enabled on each trigger or use workflow for per-step controls");
    for (const key of Object.keys(options))
      if (!Object.hasOwn(actionKeys, key)) fail(first, "Unknown action option " + key);
    if (options.trigger !== undefined && options.triggers !== undefined)
      fail(first, "Use either trigger or triggers");
    if (
      options.triggers !== undefined &&
      (!Array.isArray(options.triggers) || !options.triggers.length)
    )
      fail(first, "Provide at least one trigger");
    if (options.trigger === null) fail(first, "Expected an action trigger");
    if (
      options.onContinue !== undefined &&
      (!options.onContinue || !isNativeContinuation(options.onContinue.type))
    )
      fail(first, "Use a single native step for onContinue or compose a workflow");
    if (options.result !== undefined && options.result !== "step")
      fail(first, "Unknown result mode");
    if (
      options.settings !== undefined &&
      typeof options.settings !== "boolean" &&
      options.settings !== "lazy"
    )
      fail(first, "Unknown settings mode");
    if (
      options.arguments !== undefined &&
      options.arguments !== "dynamic" &&
      (!options.arguments ||
        typeof options.arguments !== "object" ||
        Array.isArray(options.arguments))
    )
      fail(first, "Declare named action arguments");
    for (const key of ["requests", "permissions", "variables", "conditions"] as const)
      if (options[key] !== undefined && !Array.isArray(options[key]))
        fail(first, "Expected a list for " + key);
    if (options.inputFields !== undefined) {
      if (
        !options.inputFields ||
        typeof options.inputFields !== "object" ||
        Array.isArray(options.inputFields) ||
        Object.entries(options.inputFields).some(
          ([k, v]) => !k || !["string", "number", "boolean", "json"].includes(v),
        )
      )
        fail(first, "Declare each manual input field as string, number, boolean or json");
      if (
        !(options.triggers ?? [options.trigger ?? { type: "manual" }]).some(
          (trigger) => trigger.type === "manual",
        )
      )
        fail(first, "inputFields requires a manual trigger");
    }
    if (options.collections !== undefined) {
      if (
        !options.collections ||
        typeof options.collections !== "object" ||
        Array.isArray(options.collections)
      )
        fail(first, "Declare collections by name and grant individual methods");
      for (const verbs of Object.values(options.collections)) {
        if (
          !Array.isArray(verbs) ||
          !verbs.length ||
          verbs.some((v) => !["get", "list", "query", "mutate", "batch"].includes(v))
        )
          fail(first, "Grant collection get, list, query, mutate or batch explicitly");
      }
    }
    const plan = action(options, second, first);
    const origin = readPlugin(owner).origin;
    for (const step of plan.steps) if (step.type === "script") owners.set(step.handler, origin);
    return plan;
  }
  function evaluate(n: ts.Expression): unknown {
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n))
      return read(n.expression);
    if (ts.isIdentifier(n)) {
      const value = constants.get(n.text);
      if (!value)
        fail(n, "Use local literals for metadata. Import executable modules in handlers.");

      return read(value);
    }
    if (ts.isArrayLiteralExpression(n))
      return n.elements.flatMap((item) => {
        if (!ts.isSpreadElement(item)) return [read(item)];
        const array = read(item.expression);
        if (!Array.isArray(array)) fail(item, "Expected an array");
        return array;
      });
    if (ts.isObjectLiteralExpression(n)) {
      const value: Literal = Object.create(null);
      for (const p of n.properties) {
        if (ts.isSpreadAssignment(p)) {
          Object.assign(value, read(p.expression));
          continue;
        }
        if (
          !(ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) ||
          !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) || ts.isNumericLiteral(p.name))
        )
          fail(p, "Use literal fields");
        const key = p.name.text,
          expression = ts.isPropertyAssignment(p) ? p.initializer : p.name;
        value[key] =
          key === "handler" &&
          n.properties.some(
            (v) =>
              ts.isPropertyAssignment(v) &&
              v.name.getText(file).replace(/['"]/g, "") === "type" &&
              ts.isStringLiteral(v.initializer) &&
              v.initializer.text === "script",
          )
            ? { expression }
            : read(expression);
      }
      return value;
    }
    if (ts.isStringLiteralLike(n)) return n.text;
    if (ts.isNumericLiteral(n)) return Number(n.text);
    if (
      ts.isPrefixUnaryExpression(n) &&
      n.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(n.operand)
    )
      return -Number(n.operand.text);
    if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (n.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isPropertyAccessExpression(n)) {
      const path: string[] = [];
      let base: ts.Expression = n;
      while (ts.isPropertyAccessExpression(base)) {
        path.push(base.name.text);
        base = base.expression;
      }
      const owner = ts.isIdentifier(base) && imports.get(base.text);
      if (owner && Object.hasOwn(catalogs, owner)) {
        let entry: unknown = catalogs[owner];
        for (const key of path.reverse()) {
          if (!entry || typeof entry !== "object" || !Object.hasOwn(entry, key))
            fail(n, "Unknown provider catalog entry");
          entry = (entry as Literal)[key];
        }
        return entry;
      }
    }
    if (ts.isCallExpression(n)) {
      const [first, second] = n.arguments;
      const fn = n.expression;
      if (ts.isIdentifier(fn)) {
        switch (imports.get(fn.text)) {
          case "minutes": {
            if (n.arguments.length !== 1) fail(n, "Supply a duration in whole minutes");
            return minutes(read(first) as number);
          }
          case "workflow":
            return read(first);
          case "definePlugin": {
            const cached = definitions.get(n);
            if (cached) return cached;
            const plugin = read(first) as Literal;
            definitions.set(n, plugin);
            plugins.set(plugin, n);
            return plugin;
          }
          case "customEvent": {
            if (n.arguments.length !== 2) fail(n, "Supply an event name and its declared fields");
            const [name, fields] = n.arguments.map(read) as Parameters<typeof customEvent>;
            return customEvent(name, fields);
          }
          case "externalEvent":
            if (n.arguments.length !== 2) fail(n, "Supply an external source and event name");
            return { type: "event", source: read(first), event: read(second) };
          case "event": {
            const [name, options] = n.arguments.map(read) as Parameters<typeof event>;
            if (name === "obs:obs.protocol" && !options)
              fail(n, "Select an OBS protocol event name");
            return options ? event(name, options) : event(name);
          }
        }
      }
      if (ts.isPropertyAccessExpression(fn)) {
        const method = fn.name.text;
        if (ts.isIdentifier(fn.expression) && imports.get(fn.expression.text) === "earning") {
          if (n.arguments.length !== 1) fail(n, "Supply one earning rule");
          const options = read(first);
          if (!options || typeof options !== "object" || Array.isArray(options))
            fail(n, "Supply a literal earning rule");
          if (method === "watchTime")
            return earning.watchTime(options as Parameters<typeof earning.watchTime>[0]);
          if (method === "chat") return earning.chat(options as Parameters<typeof earning.chat>[0]);
          fail(n, "Choose earning.watchTime or earning.chat");
        }
        if (
          ts.isIdentifier(fn.expression) &&
          imports.get(fn.expression.text) === "setting" &&
          Object.hasOwn(setting, method)
        )
          return { ...(read(first) as Literal), type: method };
        if (
          ts.isIdentifier(fn.expression) &&
          imports.get(fn.expression.text) === "result" &&
          method === "field"
        ) {
          const [path, label] = n.arguments.map(read);
          if (
            typeof path !== "string" ||
            !path ||
            !(label === undefined || typeof label === "string") ||
            !/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/.test(path) ||
            (label !== undefined && !/^[A-Za-z0-9_]+$/.test(label))
          )
            fail(n, "Choose a named result field and output");
          return result.field(path, label);
        }
        if (method === "withActions") {
          const { plugin, origin } = readPlugin(fn.expression);
          const actions = read(first) as Record<string, Plan>;
          for (const [id, plan] of Object.entries(actions)) {
            for (const step of plan.steps) {
              if (step.type !== "script") continue;
              const owner = owners.get(step.handler);
              if (owner && owner !== origin)
                fail(first, "Action " + id + " belongs to a different plugin");
            }
          }
          return { ...plugin, actions };
        }
        if (method === "action") return readAction(fn.expression, first, second);
      }
    }
    return fail(
      n,
      "Unsupported declaration. Use definePlugin, static data, setting helpers and action handlers.",
    );
  }
  const {
    id,
    name,
    author,
    version,
    description,
    publisherId,
    license,
    support,
    actions = {},
    settings,
    resources,
    host,
    ...rest
  } = read(root) as Declaration;
  const fields = settingFields(settings);
  const manifest: CommunityAppManifest = {
    format: "stream3.app",
    version: 1,
    metadata: {
      id,
      name,
      author,
      version,
      ...(description !== undefined ? { description } : {}),
      ...(publisherId ? { publisherId } : {}),
      ...(license ? { license } : {}),
      ...(support ? { support } : {}),
    },
    host: { ...host, api: 1 },
    ...rest,
    ...(resources
      ? {
          resources: {
            ...resources,
            currencies: resources.currencies?.map((currency) => ({
              ...currency,
              earn: [...currency.earn],
            })),
            jobNamespaces: resources.jobNamespaces ?? [],
            collections: resources.collections ?? resources.models?.map((m) => m.collection) ?? [],
          },
        }
      : {}),
    ...(fields.length ? { settings: [...fields] } : {}),
    ...(Object.keys(actions).length ? { actions: {} } : {}),
  };
  for (const plan of Object.values(actions)) {
    for (const step of plan.steps) {
      if (step.type !== "script" || !step.handler.highLevel) continue;
      step.capabilities.operations = actionGrants(
        id,
        step.handler.highLevel,
        audienceBindings(step.handler.highLevel, fields, resources?.currencies),
      );
    }
  }
  return { manifest, actions };
}
