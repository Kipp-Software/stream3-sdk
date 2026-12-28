// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSDeferredPromise,
} from "quickjs-emscripten-core";
import {
  resolveCommunityBindings,
  compileScript,
  resolveActionArguments,
  encodeJson,
  permitsDeveloperOperation,
  validateFixtureOperation,
  validateScriptResult,
  validateCommunitySettings,
  communitySettingDefaults,
  renderPluginTemplate,
} from "../generated/compiler.mjs";
import { guestLocation, handlerFile } from "./diagnostics.js";
import { checked } from "./check.js";
import { checkVariable, checkVariableCommit } from "./variable-access.js";
import { fixtures, type PluginFixtures } from "./samples.js";
import { triggeredFields } from "./trigger.js";

type Fixture = NonNullable<PluginFixtures["tests"]>[number];
function fixtureTrigger(
  test: Fixture,
  triggers: readonly { type: string }[],
  eventActions?: ReadonlySet<string>,
) {
  if (test.mode === "step") return;
  if (test.trigger !== undefined) return test.trigger;
  if (triggers.length !== 1) return;
  if (test.mode === "sample" || test.mode === "exact") return 0;
  const only = triggers[0]!;
  if (
    only.type === "manual" ||
    only.type === "timer" ||
    only.type === "cron" ||
    eventActions?.has(test.action)
  )
    return 0;
}

// Each fixture owns a fresh QuickJS context. Neither the host watchdog nor a
// published script can observe this deterministic clock or its random draws.
function fixtureClock({ now, random }: NonNullable<Fixture["clock"]>) {
  const NativeDate = Date;
  globalThis.Date = new Proxy(NativeDate, {
    apply: () => new NativeDate(now).toString(),
    construct: (target, args, type) => Reflect.construct(target, args.length ? args : [now], type),
    get: (target, key, receiver) =>
      key === "now" ? () => now : Reflect.get(target, key, receiver),
  });
  let index = 0;
  if (random)
    Math.random = () => {
      if (index >= random.length) {
        index++;
        throw Error("Fixture ran out of random draws");
      }
      return random[index++]!;
    };
  return () => {
    if (random && index !== random.length)
      throw Error("Fixture expected " + random.length + " random draws but used " + index);
  };
}

function rawTrigger(
  triggers:
    | readonly { type: string; source?: string; provider?: string; event?: string }[]
    | undefined,
  fields?: Record<string, unknown>,
) {
  const t = triggers?.length === 1 ? triggers[0] : undefined;
  if (!t) return undefined;
  const type =
    t.type === "cron"
      ? "timer"
      : t.type === "chat" || t.type === "manual" || t.type === "timer"
        ? t.type
        : "event";
  return {
    type,
    source: t.source ?? t.provider ?? String(fields?.platform ?? type),
    event: t.event ?? (type === "chat" ? "command" : t.type),
  };
}
export async function testPlugin(directory: string) {
  const { passed, components } = await testCheckedPlugin(directory, await checked(directory));
  return { passed, ...(components ? { components } : {}) };
}
export async function testCheckedPlugin(
  directory: string,
  {
    app,
    maps,
    eventActions,
  }: Pick<Awaited<ReturnType<typeof checked>>, "app"> & {
    maps?: ReadonlyMap<string, string>;
    eventActions?: ReadonlySet<string>;
  },
) {
  const { tests, components: samples } = await fixtures(directory, app.manifest);
  // Validate the exact component inputs used by preview. This can run without
  // a browser and never claims a rendered frame or a guest assertion.
  const components = app.plugins.flatMap((plugin) => plugin.components);
  for (const component of components) {
    const { id } = component,
      definition = app.manifest.components![id];
    const fields = definition.properties ?? [];
    const properties = validateCommunitySettings(fields, {
      ...communitySettingDefaults(fields),
      ...samples?.[id]?.properties,
    });
    const data = samples?.[id]?.data ?? app.samples?.[id];
    if (component.template && (data || !Object.keys(definition.inputs ?? {}).length))
      renderPluginTemplate(component.template, { ...data, properties });
  }
  const summary = { passed: tests?.length ?? 0, components: components.length };
  if (!tests?.length) {
    if (app.automations?.definitions.some((a) => a.steps.some((s) => s.type === "script")))
      throw new Error("Add at least one guest test to stream3.test.json");
    return summary;
  }
  const engine = await newQuickJSWASMModuleFromVariant(
    newVariant(variant.default, {
      wasmMemory: new WebAssembly.Memory({ initial: 256, maximum: 1024 }),
    }),
  );
  for (const [i, test] of tests.entries()) {
    const index = test.step ?? 0;
    const action = app.automations?.definitions.find((a) => a.id === test.action);
    const resolved =
      action && test.bindings
        ? resolveCommunityBindings(action, app.manifest.settings ?? [], test.bindings)
        : action;
    const step = resolved?.steps[index];
    // Match the same bound trigger and conditions as the selected script.
    const routed =
      resolved && resolved !== action && app.automations
        ? { ...app, automations: { ...app.automations, definitions: [resolved] } }
        : app;
    const label = `Test ${i + 1}, action ${test.action}, step ${index}`;
    if (!step || step.type !== "script") throw new Error(`${label} must select a script step`);
    const trigger = fixtureTrigger(test, resolved?.triggers ?? [], eventActions);
    if (resolved && resolved.triggers.length > 1 && test.mode !== "step" && trigger === undefined)
      throw Error(label + " needs an explicit trigger index or mode: step for raw input");
    if (
      trigger !== undefined &&
      resolved?.triggers[trigger]?.type !== "manual" &&
      (Object.keys(test.arguments ?? {}).length || test.companion)
    )
      throw Error(label + " cannot supply caller arguments or a companion on an automatic trigger");
    if (test.stored !== undefined && trigger === undefined)
      throw Error(`Only a trigger test accepts tests[${i}].stored`);
    const calls = test.calls ?? [];
    const runtime = engine.newRuntime();
    runtime.setMemoryLimit(32 * 1024 * 1024);
    runtime.setMaxStackSize(512 * 1024);
    const deadline = Date.now() + 10000;
    runtime.setInterruptHandler(() => Date.now() >= deadline);
    const vm = runtime.newContext();
    let pending: { promise: QuickJSDeferredPromise; result: string } | undefined;
    try {
      let callIndex = 0;
      let mismatch: string | undefined;
      const mock = vm.newFunction("mock", (handle) => {
        try {
          if (pending) throw new Error("Await each broker call before starting the next");
          const { method, input } = JSON.parse(vm.getString(handle));
          const expected = calls[callIndex++];
          if (!expected || method !== expected.method) throw new Error(`Unexpected call ${method}`);
          if (
            method === "log" &&
            (typeof input.message !== "string" || input.message.length > 1000)
          )
            throw new Error("Log messages must be text up to 1000 characters");
          if (
            method === "operations.invoke" &&
            !permitsDeveloperOperation(step.capabilities.operations, input)
          )
            throw new Error("Operation is outside this script's declared grants");
          if (method === "variables.commit")
            checkVariableCommit(step.capabilities.variables, input.changes);
          else if (method.startsWith("variables."))
            checkVariable(
              step.capabilities.variables,
              method.slice("variables.".length),
              input.scope,
              input.key,
              input.value,
            );
          if (method === "operations.invoke")
            validateFixtureOperation(input, expected.result, app.manifest);
          assert.deepEqual(
            input,
            expected.input,
            `Call ${callIndex} to ${method} has different inputs`,
          );
          const result = encodeJson(
            expected.error === undefined ? { result: expected.result } : { error: expected.error },
          );
          pending = { promise: vm.newPromise(), result };
          return pending.promise.handle;
        } catch (error) {
          mismatch ??= error instanceof Error ? error.message : "Mock mismatch";
          throw error;
        }
      });
      vm.setProp(vm.global, "__mock", mock);
      mock.dispose();
      const context = {
        deliveryId: test.deliveryId ?? "fixture-" + i,
        ...(trigger === undefined
          ? { input: test.input ?? {}, trigger: rawTrigger(resolved?.triggers, test.input) }
          : triggeredFields(
              routed,
              test.action,
              trigger,
              test.input,
              test.stored,
              test.mode === "exact" ? "exact" : "sample",
            )),
        arguments: resolveActionArguments(resolved!.argumentSchema, test.arguments ?? {}),
        ...(test.companion ? { companion: test.companion } : {}),
        locals: test.locals ?? {},
        results: test.results ?? {},
      };
      const { code: guest } = compileScript(step.source);
      const script = `((action,send)=>{
        delete globalThis.__mock;
        ${test.clock ? `const checkClock=(${fixtureClock.toString()})(${JSON.stringify(test.clock)})` : ""}
        const freeze=value=>{if(value&&typeof value==="object"){for(const item of Object.values(value))freeze(item);Object.freeze(value)}return value};
        const encode=${encodeJson.toString()};
        const call=async(method,input)=>{
          const reply=JSON.parse(await send(encode({method,input})));
          if(reply.error)throw new Error(reply.error);
          return reply.result;
        };
        const ctx=freeze({...JSON.parse(${JSON.stringify(JSON.stringify(context))}),
          operations:{invoke:(operation,input={},connectionId)=>call("operations.invoke",{operation,input,connectionId})},
          variables:{
            commit:changes=>call("variables.commit",{changes}),
            get:(scope,key)=>call("variables.get",{scope,key}),
            set:(scope,key,value)=>call("variables.set",{scope,key,value}),
            increment:(scope,key,value=1)=>call("variables.increment",{scope,key,value}),
            delete:(scope,key)=>call("variables.delete",{scope,key}),
          },
          log:message=>call("log",{message})
        });
        return action(ctx).then(value=>{${test.clock ? "checkClock();" : ""}return encode(value)});
      })(${guest},globalThis.__mock)`;
      const promise = vm.unwrapResult(vm.evalCode(script, `${test.action}.ts`));
      try {
        for (;;) {
          while (runtime.hasPendingJob()) {
            if (Date.now() >= deadline) throw new Error("Script exceeded ten seconds");
            const jobs = runtime.executePendingJobs(32);
            if (jobs.error) vm.unwrapResult(jobs);
          }
          if (mismatch) throw new Error(mismatch);
          const state = vm.getPromiseState(promise);
          if (state.type === "rejected") {
            const error = state.error.consume((handle) => vm.dump(handle));
            const location = guestLocation(
              maps?.get(handlerFile(test.action, index) + ".map"),
              test.action,
              index,
              step.source,
              script,
              error?.stack,
            );
            throw new Error(location + (error?.message ?? String(error)));
          }
          if (state.type === "fulfilled") {
            const json = state.value.consume((value) => vm.getString(value));
            if (pending) throw new Error("Await every broker call before returning");
            if (Buffer.byteLength(json) > 65536) throw new Error("Result exceeds 64 KiB");
            const actual = JSON.parse(json);
            validateScriptResult(actual);
            assert.equal(callIndex, calls.length, "Missing mock calls");
            assert.deepEqual(actual, test.expect);
            break;
          }
          // Only settle a mock after the guest yields, as the Live broker does.
          if (!pending) throw new Error("Script did not finish");
          const { promise: reply, result } = pending;
          vm.newString(result).consume((value) => reply.resolve(value));
          reply.dispose();
          pending = undefined;
        }
      } finally {
        promise.dispose();
      }
    } catch (error) {
      throw new Error(`${label} failed. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      pending?.promise.dispose();
      vm.dispose();
      runtime.dispose();
    }
  }
  return summary;
}

/** Run guest assertions and report exactly which script steps and native routes were exercised.
 * A continued guest result alone provides no evidence of executing the downstream step. */
export async function fixtureCoverage(directory: string) {
  const project = await checked(directory);
  const result = await testCheckedPlugin(directory, project);
  const { tests = [] } = await fixtures(directory, project.app.manifest);
  let routed = 0,
    raw = 0;
  const gaps: string[] = [];
  const actions = (project.app.automations?.definitions ?? []).map((action) => {
    const cases = tests.filter((test) => test.action === action.id);
    const routes = new Set<number>();
    for (const test of cases) {
      const trigger = fixtureTrigger(test, action.triggers, project.eventActions);
      if (trigger === undefined) raw++;
      else {
        routed++;
        routes.add(trigger);
      }
    }
    const steps = action.steps.flatMap((step, index) => {
      if (step.type !== "script" || step.enabled === false) return [];
      const selected = cases.filter((test) => (test.step ?? 0) === index);
      const continued = selected.filter((test) => test.expect?.type === "continue").length;
      if (!selected.length) gaps.push(action.id + " step " + index);
      else if (action.steps[index + 1] && !continued)
        gaps.push(action.id + " step " + index + " continue");
      return [{ index, tested: selected.length, continued }];
    });
    if (steps.length)
      action.triggers.forEach((trigger, i) => {
        if (
          trigger.enabled !== false &&
          !(trigger.type === "manual" && trigger.test) &&
          !routes.has(i)
        )
          gaps.push(action.id + " trigger " + i);
      });
    return { action: action.id, steps, triggers: [...routes].sort((a, b) => a - b) };
  });
  return { ...result, scope: "guest", routed, raw, actions, gaps };
}
