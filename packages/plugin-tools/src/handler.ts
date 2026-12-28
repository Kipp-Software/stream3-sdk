// SPDX-License-Identifier: AGPL-3.0-or-later
import MagicString from "magic-string";
import ts from "typescript-language-service";
import { relative } from "node:path";
import {
  automationReferences,
  communityGrantBindings,
  permitsDeveloperOperation,
  type JsonValue,
} from "../generated/compiler.mjs";
import type { OperationGrant } from "@stream3/plugin/permissions";
import {
  audienceOperations,
  currencyOperations,
  payoutRule,
  type AudienceVerb,
  type CurrencyVerb,
} from "@stream3/plugin/loyalty";
import { providerName } from "@stream3/plugin/providers";
import type { Diagnostic } from "./check.js";
import type { Handler } from "./declaration.js";

function definition(checker: ts.TypeChecker, id: ts.Identifier) {
  let symbol = checker.getSymbolAtLocation(id);
  if (ts.isShorthandPropertyAssignment(id.parent))
    symbol = checker.getShorthandAssignmentValueSymbol(id.parent);
  return declaration(checker, symbol);
}
function declaration(checker: ts.TypeChecker, symbol: ts.Symbol | undefined) {
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  return symbol?.valueDeclaration;
}
function fail(root: string, node: ts.Node, message: string): Diagnostic {
  const file = node.getSourceFile(),
    { line, character } = file.getLineAndCharacterOfPosition(node.getStart());
  return { file: relative(root, file.fileName), line: line + 1, column: character + 1, message };
}
export function validateModule(
  root: string,
  node: ts.Node,
  checker: ts.TypeChecker,
  overlay: boolean,
  issues: Diagnostic[],
) {
  function visit(n: ts.Node) {
    if (ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword)
      issues.push(fail(root, n, "Use static imports for local modules."));
    if (
      !overlay &&
      ts.isIdentifier(n) &&
      !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
    ) {
      const source = definition(checker, n)?.getSourceFile();
      if (
        (source?.isDeclarationFile && /[/\\]lib\.(dom|webworker)[.]/.test(source.fileName)) ||
        (n.text === "globalThis" && !source)
      ) {
        issues.push(
          fail(
            root,
            n,
            n.text + " is unavailable in a QuickJS handler. Use a Live operation or an overlay.",
          ),
        );
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(node);
}

function wrapsExpression(n: ts.Node) {
  return (
    ts.isParenthesizedExpression(n) ||
    ts.isSatisfiesExpression(n) ||
    ts.isNonNullExpression(n) ||
    ts.isTypeAssertionExpression(n) ||
    ts.isAsExpression(n)
  );
}

/** Follow immutable bindings and type wrappers without evaluating project code. */
function resolve(checker: ts.TypeChecker, n: ts.Node, seen = new Set<ts.Node>()): ts.Node {
  if (seen.has(n)) return n;
  seen.add(n);
  if (ts.isIdentifier(n)) {
    const declaration = definition(checker, n);
    if (declaration) return resolve(checker, declaration, seen);
  }
  if (ts.isVariableDeclaration(n) && n.parent.flags & ts.NodeFlags.Const && n.initializer)
    return resolve(checker, n.initializer, seen);
  if (ts.isExportAssignment(n) || wrapsExpression(n)) return resolve(checker, n.expression, seen);
  return n;
}

function literal(checker: ts.TypeChecker, n: ts.Node): JsonValue | undefined {
  while (wrapsExpression(n)) n = n.expression;
  // A type assertion cannot change a literal's value. Only propagate scalar
  // constants: object contents may have changed since their declaration.
  const scalar = ts.isIdentifier(n) ? resolve(checker, n) : n;
  if (ts.isStringLiteralLike(scalar)) return scalar.text;
  if (ts.isNumericLiteral(scalar)) return Number(scalar.text);
  if (scalar.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (scalar.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (scalar.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(n)) {
    const items: JsonValue[] = [];
    for (const item of n.elements) {
      const value = literal(checker, item);
      if (value === undefined) return undefined;
      items.push(value);
    }
    return items;
  }
  if (ts.isObjectLiteralExpression(n)) {
    const fields: Record<string, JsonValue> = Object.create(null);
    for (const property of n.properties) {
      if (!ts.isPropertyAssignment(property)) return undefined;
      const field = key(checker, property.name);
      const value = literal(checker, property.initializer);
      if (typeof field !== "string" || value === undefined) return undefined;
      fields[field] = value;
    }
    return fields;
  }
  const type = checker.getTypeAtLocation(n);
  if (type.isStringLiteral() || type.isNumberLiteral()) return type.value;
  if (type === checker.getTrueType()) return true;
  if (type === checker.getFalseType()) return false;
  return undefined;
}

function key(checker: ts.TypeChecker, name: ts.Node) {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return literal(checker, name.expression);
  return undefined;
}

/** Resolve bindings by symbol, so local shadowing and unrelated invoke methods
 * are ignored. Only descend through properties rooted at this action's parameter. */
function contextPath(
  checker: ts.TypeChecker,
  context: ts.ParameterDeclaration | undefined,
  node: ts.Node,
  seen = new Set<ts.Node>(),
): string[] | undefined {
  if (seen.has(node)) return;
  const n = resolve(checker, node, seen);
  if (n === context) return [];
  // Compiled-script review has no source-level handler identity. Include the
  // broker global and helper parameters as potential contexts for advisory use.
  if (!context && (ts.isParameter(n) || (ts.isIdentifier(n) && n.text === "ctx"))) return [];
  let base: ts.Node, name: unknown;
  if (ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent)) {
    base = n.parent.parent;
    if (n.dotDotDotToken) return contextPath(checker, context, base, seen);
    name = key(checker, n.propertyName ?? n.name);
  } else if (ts.isPropertyAccessExpression(n)) {
    base = n.expression;
    name = n.name.text;
  } else if (ts.isElementAccessExpression(n)) {
    base = n.expression;
    name = literal(checker, n.argumentExpression);
  } else return;
  if (typeof name !== "string") return;
  const path = contextPath(checker, context, base, seen);
  if (path) return [...path, name];
}

/** Check only what is known. Let a dynamic value take the grant's value as a
 * possible match, then use the very same grant predicate as Live. */
function matchesGrant(
  checker: ts.TypeChecker,
  grant: OperationGrant,
  args: readonly ts.Expression[],
) {
  if (args.some(ts.isSpreadElement)) return true;
  const [input, connection] = args;
  const selected = connection && literal(checker, connection);
  const connectionId =
    connection &&
    (typeof selected !== "string" || grant.connectionId?.startsWith("$")
      ? grant.connectionId
      : selected);
  const source = input && resolve(checker, input);
  let fields: Record<string, JsonValue> | undefined;
  if (source && ts.isObjectLiteralExpression(source)) {
    fields = Object.create(null) as Record<string, JsonValue>;
    for (const property of source.properties) {
      const field = property.name && key(checker, property.name);
      if (typeof field !== "string") {
        // Spreads and computed keys may supply or replace any earlier property.
        fields = { ...grant.inputs };
        continue;
      }
      const value = ts.isPropertyAssignment(property)
        ? literal(checker, property.initializer)
        : ts.isShorthandPropertyAssignment(property)
          ? literal(checker, property.name)
          : undefined;
      const pin = grant.inputs?.[field];
      const binding =
        typeof pin === "string" &&
        pin.startsWith("$") &&
        Object.hasOwn(communityGrantBindings, field) &&
        (field !== "broadcasterId" || grant.inputs?.provider === "twitch") &&
        communityGrantBindings[field as keyof typeof communityGrantBindings].some(
          (id) => id === grant.id,
        );
      if (value !== undefined && !binding) fields[field] = value;
      else if (pin !== undefined) fields[field] = pin;
      else delete fields[field];
    }
  } else if (source) fields = grant.inputs;
  return permitsDeveloperOperation([grant], { operation: grant.id, input: fields, connectionId });
}

/** Review compiled bundles too, including workflows authored outside this
 * project. Bind symbols against just this in-memory script, with no resolution. */
export function operationUsage(source: string, grants: ReadonlySet<string>) {
  const name = "guest.ts";
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2023, true);
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, types: [] };
  const checker = ts
    .createProgram([name], options, {
      ...ts.createCompilerHost(options),
      getSourceFile: (path) => (path === name ? file : undefined),
      fileExists: (path) => path === name,
      readFile: (path) => (path === name ? source : undefined),
    })
    .getTypeChecker();
  const seen = new Set<string>();
  const providers = new Map(Array.from(grants, (id) => [providerName(id), id]));
  let dynamic = false;
  function record([domain, member, method]: string[]) {
    if (domain === "settings" && grants.has("core.community-settings"))
      seen.add("core.community-settings");
    if (domain === "requests" && member && grants.has("core.community-request"))
      seen.add("core.community-request");
    if (domain === "providers" && method) {
      const id = providers.get(member + "." + method);
      if (id) seen.add(id);
    }
    if ((domain === "currencies" && method) || (domain === "audience" && member)) {
      const id =
        domain === "currencies"
          ? currencyOperations[method as CurrencyVerb]
          : audienceOperations[member as AudienceVerb];
      if (grants.has(id)) seen.add(id);
      if (grants.has("core.community-settings")) seen.add("core.community-settings");
    }
    if (domain === "collections" && method) {
      const id = "core.collection-" + (method === "set" || method === "remove" ? "mutate" : method);
      if (grants.has(id)) seen.add(id);
    }
  }
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const path = contextPath(checker, undefined, node.expression);
      if (path?.length === 2 && path[0] === "operations" && path[1] === "invoke") {
        const id = node.arguments[0] && literal(checker, node.arguments[0]);
        if (typeof id === "string") seen.add(id);
        else dynamic = true;
      }
    }
    if (
      ts.isBindingElement(node) ||
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const path = contextPath(checker, undefined, node);
      if (path) record(path);
      else if (ts.isElementAccessExpression(node)) {
        const target = contextPath(checker, undefined, node.expression);
        if (
          target &&
          ["requests", "providers", "collections", "audience", "currencies"].includes(target[0])
        )
          dynamic = true;
      }
    }
    ts.forEachChild(node, visit);
  }
  // The compiler emits a single bundled module, followed by permission adapters.
  // Inspect the module only. The adapters mention every grant by construction.
  const [entry] = file.statements;
  const bundle =
    entry &&
    ts.isVariableStatement(entry) &&
    entry.declarationList.declarations[0]?.name.getText(file) === "__handler";
  visit(bundle ? entry : file);
  return { seen, dynamic };
}

/** Check only this handler. Imported helpers can serve other actions or
 * dispatch dynamically, so Live still authorizes every invocation. */
function validateCalls(
  root: string,
  target: ts.Node,
  checker: ts.TypeChecker,
  grants: readonly OperationGrant[],
  helperGrants: readonly OperationGrant[],
  issues: Diagnostic[],
) {
  let fn = resolve(checker, target);
  // Namespace imports may select an exported handler by property or key.
  if (ts.isPropertyAccessExpression(fn) || ts.isElementAccessExpression(fn)) {
    const name = ts.isPropertyAccessExpression(fn)
      ? fn.name.text
      : literal(checker, fn.argumentExpression);
    if (typeof name !== "string") return;
    const symbol = checker.getTypeAtLocation(fn.expression).getProperty(name);
    const selected = declaration(checker, symbol);
    if (selected) fn = resolve(checker, selected);
  }
  if (!(ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)))
    return;
  const context = fn.parameters[0];
  if (!context) return;
  function check(call: ts.CallExpression) {
    const path = contextPath(checker, context, call.expression);
    if (!path) return;
    const [domain, member, method] = path;
    let operation: unknown, position: ts.Node, args: readonly ts.Expression[];
    if (domain === "operations" && member === "invoke" && path.length === 2) {
      const [id, ...rest] = call.arguments;
      if (!id || ts.isSpreadElement(id)) return;
      position = id;
      operation = literal(checker, id);
      args = rest;
    } else if (domain === "currencies" && path.length === 3) {
      operation = currencyOperations[method as CurrencyVerb];
      if (
        !helperGrants.some(
          (grant) =>
            grant.id === operation &&
            grant.inputs?.currency === member &&
            ((method !== "setChat" && method !== "setWatchTime") ||
              grant.inputs?.rule === payoutRule[method]),
        )
      )
        issues.push(
          fail(
            root,
            call.expression,
            operation + " requires a declared grant for currency " + member + ".",
          ),
        );
      return;
    } else if (domain === "audience" && path.length === 2) {
      operation = audienceOperations[member as AudienceVerb];
      if (!helperGrants.some((grant) => grant.id === operation))
        issues.push(
          fail(root, call.expression, operation + " requires a declared audience grant."),
        );
      return;
    } else if (domain === "providers" && path.length === 3) {
      position = call.expression;
      const provider = member + "." + method;
      operation = grants.find((grant) => providerName(grant.id) === provider)?.id ?? provider;
      args = call.arguments;
    } else return;
    if (typeof operation !== "string") return;
    const candidates = grants.filter((grant) => grant.id === operation);
    if (!candidates.length)
      issues.push(fail(root, position, operation + " requires a declared operation grant."));
    else if (!candidates.some((grant) => matchesGrant(checker, grant, args)))
      issues.push(
        fail(root, position, operation + " does not match any granted connection and inputs."),
      );
  }
  function visit(n: ts.Node) {
    if (ts.isCallExpression(n)) check(n);
    ts.forEachChild(n, visit);
  }
  visit(fn);
}
/** References are flat keys in Live's run frame, including keys containing dots.
 * A handler can deliberately return a dictionary. In that case field membership
 * is dynamic, while the enclosing output label still has to match. */
export function validateContinuation(
  root: string,
  handler: Handler,
  checker: ts.TypeChecker,
  issues: Diagnostic[],
) {
  const options = handler.highLevel;
  if (!options?.onContinue) return;
  const { expression, declaration = expression } = handler;
  const { output = "result", arguments: args } = options;
  const fields = new Set<string>();
  let dynamic = false;
  function collect(type: ts.Type, step: boolean) {
    if (type.isUnion()) {
      for (const variant of type.types) collect(variant, step);
      return;
    }
    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
      dynamic = true;
      return;
    }
    if (step) {
      const kind = type.getProperty("type");
      if (kind) {
        const tag = checker.getTypeOfSymbolAtLocation(kind, expression);
        if (tag.isStringLiteral() && tag.value !== "continue") return;
      }
      const payload = type.getProperty("output");
      if (payload) collect(checker.getTypeOfSymbolAtLocation(payload, expression), false);
      return;
    }
    if (type.getStringIndexType()) dynamic = true;
    for (const property of type.getProperties()) fields.add(property.getName());
  }
  for (const signature of checker.getTypeAtLocation(expression).getCallSignatures()) {
    const result = signature.getReturnType();
    collect(checker.getAwaitedType(result) ?? result, options.result === "step");
  }
  const refs = new Set<string>();
  function inspect(value: unknown) {
    if (typeof value === "string") {
      for (const ref of automationReferences(value)) refs.add(ref);
      for (const [raw] of value.matchAll(/\{\{\s*!?\s*(?:arg|result)\.[^{}]*\}\}/g)) {
        if (automationReferences(raw).length === 0)
          issues.push(
            fail(
              root,
              declaration,
              "Invalid continuation reference " + raw + ". Use a quoted key for punctuation.",
            ),
          );
      }
    } else if (value && typeof value === "object")
      for (const item of Object.values(value)) inspect(item);
  }
  inspect(options.onContinue);
  for (const ref of refs) {
    if (
      ref.startsWith("arg.") &&
      args !== "dynamic" &&
      (!args || !Object.hasOwn(args, ref.slice(4)))
    )
      issues.push(fail(root, declaration, "Unknown action argument " + ref + " in onContinue."));
    if (!ref.startsWith("result.")) continue;
    const prefix = "result." + output + ".";
    const key = ref.slice(prefix.length);
    if (!output || !ref.startsWith(prefix) || !key)
      issues.push(
        fail(
          root,
          declaration,
          "Unknown action output " +
            ref +
            " in onContinue." +
            (output ? " Use " + prefix + "<field>." : " Output capture is disabled."),
        ),
      );
    else if (!dynamic && !fields.has(key))
      issues.push(
        fail(
          root,
          declaration,
          "The handler does not return " + key + " for " + ref + " in onContinue.",
        ),
      );
  }
}

/** Retain just the local bindings used by this handler, preserving original source positions. */
export function handlerSource(
  root: string,
  file: ts.SourceFile,
  expression: ts.Expression,
  checker: ts.TypeChecker,
  grants: readonly OperationGrant[],
  helperGrants: readonly OperationGrant[],
  issues: Diagnostic[],
) {
  validateCalls(root, expression, checker, grants, helperGrants, issues);
  const included = new Set<ts.Node>();
  function include(node: ts.Node) {
    if (included.has(node)) return;
    included.add(node);
    validateModule(root, node, checker, false, issues);
    function visit(n: ts.Node) {
      if (ts.isTypeNode(n)) return;
      if (ts.isIdentifier(n)) {
        const declaration = definition(checker, n);
        if (declaration?.getSourceFile() === file) {
          if (ts.isFunctionDeclaration(declaration) && declaration.parent === file)
            include(declaration);
          if (
            ts.isVariableDeclaration(declaration) &&
            ts.isVariableStatement(declaration.parent.parent) &&
            declaration.parent.parent.parent === file
          )
            include(declaration);
        }
      }
      ts.forEachChild(n, visit);
    }
    visit(node);
  }
  include(expression);
  // Esbuild composes this intermediate map with its own output map. Keep the
  // exact author text, including comments and multi-variable declarations.
  for (const statement of file.statements)
    if (ts.isImportDeclaration(statement)) included.add(statement);
  const source = new MagicString(file.text);
  let cursor = 0;
  for (const n of [...included].sort((a, b) => a.getStart() - b.getStart())) {
    const start = n.getStart();
    if (cursor < start) source.remove(cursor, start);
    const prefix =
      n === expression ? "export default " : ts.isVariableDeclaration(n) ? "const " : "";
    if (prefix) source.appendRight(start, prefix);
    if (!ts.isImportDeclaration(n)) source.appendLeft(n.end, ";\n");
    else source.appendLeft(n.end, "\n");
    cursor = n.end;
  }
  if (cursor < file.text.length) source.remove(cursor, file.text.length);
  const map = source.generateMap({ hires: "boundary", includeContent: true, source: "plugin.ts" });
  return source.toString() + "\n//# sourceMappingURL=" + map.toUrl();
}
