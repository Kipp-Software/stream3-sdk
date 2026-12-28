// SPDX-License-Identifier: AGPL-3.0-or-later
/// <reference lib="esnext.disposable" preserve="true" />
import {
  validateLiveScenario,
  validateLiveTestInput,
  providerStep,
} from "../generated/compiler.mjs";
import type {
  OperationInputs as DeveloperOperationInputs,
  OperationOutputs as DeveloperOperationOutputs,
  DeveloperConnectionOperationId,
} from "@stream3/plugin/guest";
export { validateLiveScenario };
import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type {
  LiveAdmission,
  LiveCommand,
  LiveCollectionAssertion,
  LivePointsAssertion,
  LiveProviderState,
  LiveDouble,
  LiveInput,
  LiveInstall,
  LivePresence,
  LiveOptions,
  LivePairing,
  LiveScenario,
  LiveTrace,
  LiveTranscript,
  LiveVariableAssertion,
} from "@stream3/plugin/isolated-contract";

export type {
  LiveAdmission,
  LiveDouble,
  LiveInput,
  LiveInstall,
  LivePresence,
  LiveOptions,
  LivePairing,
  LiveScenario,
  LiveTrace,
  LiveTranscript,
  LiveVariableAssertion,
  LiveCollectionAssertion,
  LivePointsAssertion,
  LiveProviderState,
};
export type { LiveChatMessage } from "@stream3/plugin/isolated-contract";

type ProviderId = Extract<
  keyof DeveloperOperationInputs,
  | `core.${"desktop" | "joystick" | "vtube" | "meld" | "voicemod" | "speakerbot"}-${string}`
  | "core.emote-catalog"
  | "core.broadcast-snapshot"
  | `${"obs" | "obs-read" | "platform" | "chat" | "audio" | "http" | "discord" | "elgato" | "core-desktop"}.${string}`
>;
type ProviderCall = {
  [K in ProviderId]: {
    operation: K;
    input: DeveloperOperationInputs[K];
  } & (K extends DeveloperConnectionOperationId
    ? { connectionId: string }
    : { connectionId?: never }) &
    (
      | { reject: true; result?: never }
      | { reject?: false; result: DeveloperOperationOutputs[K] }
      | (K extends "chat.send"
          ? { input: { provider: "twitch" }; reject?: false; result?: never }
          : never)
    );
}[ProviderId];

/** Accept the same operation IDs, typed inputs and connection scope as the guest. */
export function providerDouble(call: ProviderCall): LiveDouble {
  const { reject, result, ...request } = call;
  const step = providerStep(request);
  const double: LiveDouble = reject
    ? { step, reject: true }
    : result === undefined
      ? { step }
      : { step, result: result as LiveDouble["result"] };
  validateLiveTestInput("doubles", [double]);
  return double;
}

type Outputs = Extract<LiveCommand, { type: "inspect" }>["outputs"];
const generated = new URL("../generated/", import.meta.url);
const target = new URL("isolated-live.mjs", generated);
function launch(directory: string) {
  const child = fork(target, [], {
    cwd: directory,
    env: {},
    execArgv: [
      "--permission",
      "--allow-net",
      "--allow-child-process",
      "--allow-fs-read=" + fileURLToPath(generated),
      "--allow-fs-read=" + directory,
      "--allow-fs-write=" + directory,
    ],
    serialization: "advanced",
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  let active = false;
  const ended = new Promise<void>((resolve) => child.once("close", () => resolve()));
  const exited = Error(
    "The isolated Live target stopped. Check your Node version and installation.",
  );
  return {
    async send<T>(command: LiveCommand): Promise<T> {
      if (active) throw Error("Await the preceding Live test command first");
      if (!child.connected) throw exited;
      active = true;
      const controller = new AbortController();
      const stop = () => controller.abort();
      try {
        const response = once(child, "message", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        });
        child.once("close", stop);
        child.send(command, (e) => {
          if (e) controller.abort();
        });
        const [{ result, error }] = await response.catch(() => {
          child.kill("SIGKILL");
          if (controller.signal.aborted) throw exited;
          throw Error("Isolated Live timed out. Operation outcome unknown.");
        });
        if (error) throw Error(error);
        return result;
      } finally {
        child.off("close", stop);
        controller.abort();
        active = false;
      }
    },
    async stop(crash = false) {
      if (!crash && child.connected) await this.send({ type: "close" }).catch(() => {});
      child.kill("SIGKILL");
      await ended;
    },
  };
}
const assertZip = (bytes: Uint8Array) => {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 36 * 1024 * 1024)
    throw Error("Supply the bytes of a packed ZIP up to 36 MiB");
};

/**
 * Start an isolated Studio and Live from one packed ZIP. No workspace, address
 * or credentials are accepted. Use await using or close() to remove the temporary profile.
 */
export async function startLiveTest(archive: Uint8Array, options: LiveOptions = {}) {
  assertZip(archive);
  validateLiveTestInput("options", options);
  const accounts = structuredClone(options.accounts);
  const tracking = structuredClone(options.tracking);
  const connections = structuredClone(options.connections);
  const digest = createHash("sha256")
    .update(await readFile(new URL("compiler.mjs", generated)))
    .digest("hex");
  const directory = await realpath(await mkdtemp(join(tmpdir(), "stream3-isolated-")));
  let processOwner: ReturnType<typeof launch> | undefined;
  let now = options.now;
  const open = async () => {
    processOwner = launch(directory);
    return processOwner.send<LiveInstall | null>({
      type: "open",
      digest,
      now,
      onAir: options.onAir,
      tracking,
      accounts,
      connections,
    });
  };
  const send = async <T>(command: LiveCommand): Promise<T> => {
    if (!processOwner) throw Error("The isolated Live profile is closed");
    return processOwner.send<T>(command);
  };
  const dispose = async () => {
    try {
      const owner = processOwner;
      processOwner = undefined;
      await owner?.stop();
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    }
  };
  const submit = async (input: LiveInput) => {
    validateLiveTestInput("input", input);
    return send<LiveAdmission>({ type: "admit", input });
  };
  const inspect = async (id: string, outputs?: Outputs) => {
    if (outputs !== undefined) validateLiveTestInput("outputs", outputs);
    return send<LiveTrace>({ type: "inspect", id, outputs });
  };
  const wait = async (
    id: string,
    {
      timeoutMs = 15000,
      until,
    }: {
      timeoutMs?: number;
      until?: "waiting" | "running" | { step: number; status: string };
    } = {},
  ) => {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw Error("Use a positive timeout");
    const started = performance.now();
    do {
      const trace = await inspect(id);
      if (
        trace.status === until ||
        (typeof until === "object" &&
          trace.steps.some((step) => step.index === until.step && step.status === until.status)) ||
        !["running", "queued", "waiting"].includes(trace.status)
      )
        return trace;
      await delay(20);
    } while (performance.now() - started < timeoutMs);
    throw Error("Timed out waiting for the Live run. The run may still be active.");
  };
  try {
    await open();
    let installation = await send<LiveInstall>({ type: "install", archive, options });
    return {
      get installation() {
        return structuredClone(installation);
      },
      /** Native Studio rechecks the approved list. The previous list is the default. */
      async update(
        archive: Uint8Array,
        options: Omit<
          LiveOptions,
          | "now"
          | "onAir"
          | "tracking"
          | "targets"
          | "observeEvents"
          | "accounts"
          | "connections"
          | "collections"
          | "groups"
          | "quotes"
          | "points"
          | "providers"
          | "variables"
        > = {},
      ) {
        assertZip(archive);
        validateLiveTestInput("options", options);
        installation = await send<LiveInstall>({ type: "install", archive, options });
        return structuredClone(installation);
      },
      /** Send a synthetic provider event, submit a deployed manual action or use a packaged control. */
      submit,
      /** Submit a complete native audience sample at the current isolated clock. */
      async presence(sample: LivePresence) {
        validateLiveTestInput("presence", sample);
        await send({ type: "presence", sample });
      },
      /** Save owner edits through Studio's current settings revision. */
      async configure(values: NonNullable<LiveOptions["settings"]>) {
        validateLiveTestInput("settings", values);
        return send<void>({ type: "settings", values });
      },
      /** Replace selected synthetic feeds. The host issues fresh references and rewards. */
      async setProviders(state: LiveProviderState) {
        validateLiveTestInput("providers", state);
        return send<void>({ type: "providers", state });
      },
      /** Confirm the selected schedule state or the completed child of a particular run. */
      assertTarget(slot: string, expected: Extract<LiveCommand, { type: "target" }>["expected"]) {
        return send<string | undefined>({ type: "target", slot, expected });
      },
      /** Submit exactly one matching run and wait for a terminal status. */
      async run(input: LiveInput) {
        const admission = await submit(input);
        if (admission.matched !== 1 || admission.runs.length !== 1)
          throw Error("Expected one admitted run. Use submit() for duplicate or multiple matches.");
        return wait(admission.runs[0]);
      },
      /** Compare exact step outputs in the child. Raw fields never enter the trace. */
      inspect,
      /** Assert selected saved values or missing keys without exposing the profile contents. */
      async assertVariables(expected: LiveVariableAssertion[]) {
        validateLiveTestInput("variables", expected);
        return send<void>({ type: "variables", expected });
      },
      async assertCollections(expected: LiveCollectionAssertion[]) {
        validateLiveTestInput("collections", expected);
        return send<void>({ type: "collections", expected });
      },
      async assertPoints(expected: LivePointsAssertion[]) {
        validateLiveTestInput("points", expected);
        return send<void>({ type: "points", expected });
      },
      wait,
      /** Queue exact expected external calls. Unmatched calls fail closed. */
      expect: async (...doubles: LiveDouble[]) => {
        validateLiveTestInput("doubles", doubles);
        return send<void>({ type: "expect", doubles });
      },
      transcript: () => send<LiveTranscript>({ type: "transcript" }),
      /** Only the approved companion grant is exposed. Keep the returned token out of reports. */
      pair: () => send<LivePairing>({ type: "pair" }),
      developerUrl: () => send<string>({ type: "url" }),
      revoke: (grantId: string) => send<void>({ type: "revoke", grantId }),
      async advance(milliseconds: number) {
        now = await send<number>({ type: "advance", milliseconds });
        return now;
      },
      /** Reopen the same temporary databases. Ephemeral doubles and connections are discarded. */
      async restart({ interrupt = false } = {}) {
        if (!processOwner) throw Error("The isolated Live profile is closed");
        await processOwner.stop(interrupt);
        const restored = await open();
        if (!restored) throw Error("Isolated installation was lost");
        installation = restored;
      },
      close: dispose,
      [Symbol.asyncDispose]: dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export type LiveTest = Awaited<ReturnType<typeof startLiveTest>>;
/** Run serial assertions with shared isolated storage and no provider access. */
export async function testLivePlugin(archive: Uint8Array, scenario: LiveScenario) {
  validateLiveScenario(scenario);
  const { cases, ...options } = scenario;
  await using live = await startLiveTest(archive, options);
  const traces: LiveTrace[] = [];
  const history: LiveTranscript["calls"] = [];
  for (const [
    index,
    { input, advance, doubles, expect, restart, settings, providers, presence },
  ] of cases.entries()) {
    if (restart) {
      history.push(...(await live.transcript()).calls);
      await live.restart();
    }
    if (advance !== undefined) await live.advance(advance);
    if (settings) await live.configure(settings);
    if (providers) await live.setProviders(providers);
    if (presence) await live.presence(presence);
    if (doubles) await live.expect(...doubles);
    const trace = await live.run(input);
    if (
      !expect ||
      trace.status !== expect.status ||
      (expect.action !== undefined && trace.action !== expect.action) ||
      (expect.reason !== undefined && trace.reason !== expect.reason) ||
      (expect.steps !== undefined &&
        JSON.stringify(trace.steps.map((step) => step.type)) !== JSON.stringify(expect.steps))
    )
      throw Error(
        `Live case ${index + 1} differed. Received ${trace.status} (${trace.reason ?? "no failure"}) at ${trace.steps.at(-1)?.type ?? "admission"}`,
      );
    if (expect.outputs) await live.inspect(trace.id, expect.outputs);
    if (expect.variables) await live.assertVariables(expect.variables);
    if (expect.collections) await live.assertCollections(expect.collections);
    if (expect.points) await live.assertPoints(expect.points);
    const transcript = await live.transcript();
    if (transcript.remaining || transcript.calls.some((call) => !call.matched))
      throw Error(`Live case ${index + 1} had missing or unexpected provider calls`);
    traces.push(trace);
  }
  const transcript = await live.transcript();
  return {
    passed: traces.length,
    traces,
    transcript: { ...transcript, calls: [...history, ...transcript.calls] },
  };
}
