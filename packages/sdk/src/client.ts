// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import {
  validateOperationFields,
  operationSubmission,
  type DeveloperOperationInput,
} from "./operations.js";
import { viewerWorkflows, type ViewerOperation } from "./viewers.js";
import { studioLookups, type StudioInventory } from "./studio.js";
import { runtimeControls, type RuntimeControl } from "./controls.js";
import { triggerControls, type TriggerControl } from "./triggers.js";
import { audiencePages, pointsWorkflows, type PointsOperation } from "./points.js";
import { accountReads, type AccountRead } from "./accounts.js";
import { pairedApps } from "./apps.js";
import { supervise, type CompanionService, type SupervisionOptions } from "./supervise.js";
export type { CompanionService, SupervisionOptions } from "./supervise.js";
import { encodeJson } from "./contracts/developer-json.js";
import { parseResponse } from "./response.js";
import { createWebSocketTransport } from "./websocket.js";
import { eventSubscription } from "./subscription.js";
import type { EventSubscription } from "./events.js";
import type {
  OperationReceipt,
  OperationRun,
  TypedOperationSubmission,
  DeveloperOperationId,
} from "./operations.js";
import type { VariableChange } from "./variables.js";
import type { CommandTransport } from "./transports.js";
export type {
  DeveloperError,
  DeveloperErrorCode,
  DeveloperMethods,
  JsonValue,
} from "./contracts/developer-types.js";
import type {
  OperationSubmission,
  VariableMutation,
  ActionSubmission,
  DeveloperMethod,
  DeveloperMethods,
  DeveloperResponse,
  DeveloperEventType,
  CompanionCommand,
  DeveloperErrorCode,
} from "./contracts/developer-types.js";
/** API error with a stable code, status, and ID for the failed request. */
export class DeveloperApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: DeveloperErrorCode,
    readonly requestId: string,
  ) {
    super(message);
    this.name = "DeveloperApiError";
  }
}
export type RequestOptions = {
  /** Stop the request or wait. A run already accepted by the app continues. */
  signal?: AbortSignal;
};
export type WaitOptions = RequestOptions & {
  /** Overall wait deadline (1–2,147,483,647 ms). Defaults to 60,000. Use null for no overall deadline. */
  timeoutMs?: number | null;
};
export type ClientOptions = {
  /** Local HTTP URL from Developer API settings. */
  url: string;
  /** Token shown once when you create the grant. */
  token: string;
  /** Transport for commands. Defaults to HTTP. */
  transport?: CommandTransport;
  /** Timeout for each request (1–2,147,483,647 ms). Defaults to 10,000. */
  timeoutMs?: number;
};

function validateTimeout(timeoutMs: number): number {
  // Node schedules overflowing timer delays after 1 ms.
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647)
    throw new RangeError("timeoutMs must be an integer between 1 and 2147483647 milliseconds");
  return timeoutMs;
}

/**
 * Connect to the local Developer API. Call `close()` when finished.
 * Mutations are never retried automatically.
 * If a mutation times out, check its receipt before retrying it yourself.
 */
export function createClient({ url, token, transport = "http", timeoutMs = 10000 }: ClientOptions) {
  validateTimeout(timeoutMs);
  const base = new URL(url);
  if (
    base.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(base.hostname) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error("Use the local HTTP URL from Developer API settings");
  const lifetime = new AbortController();
  const subscriptions = new Map<
    string,
    Pick<ReturnType<typeof eventSubscription>, "receive" | "fail">
  >();
  const websocket = createWebSocketTransport(
    base,
    token,
    timeoutMs,
    (frame) => subscriptions.get(frame.subscriptionId)?.receive(frame),
    (error) => {
      for (const subscription of subscriptions.values()) subscription.fail(error);
    },
  );
  function request<K extends DeveloperMethod>(
    method: K,
    input: DeveloperMethods[K]["input"],
    requestOptions: RequestOptions = {},
  ): Promise<DeveloperMethods[K]["output"]> {
    return sendRequest(method, input, requestOptions);
  }
  async function sendRequest<K extends DeveloperMethod>(
    method: K,
    input: DeveloperMethods[K]["input"],
    requestOptions: RequestOptions,
    onSent?: (peer: WebSocket) => void,
  ): Promise<DeveloperMethods[K]["output"]> {
    const signal = AbortSignal.any([
      lifetime.signal,
      ...(requestOptions.signal ? [requestOptions.signal] : []),
      AbortSignal.timeout(timeoutMs),
    ]);
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    const body = encodeJson({ version: 1, id, method, input });
    let reply: DeveloperResponse;
    if (transport === "websocket" || method.startsWith("events.")) {
      reply = await websocket.send(id, body, signal, onSent);
    } else {
      const response = await fetch(new URL("/developer/v1/rpc", base), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body,
        signal,
        redirect: "error",
      });
      reply = parseResponse(await response.json());
    }
    // Live can reject an HTTP request before reading its ID.
    if (reply.id !== id && !(reply.id === "" && "error" in reply))
      throw new Error("Invalid public API response");
    if ("error" in reply)
      throw new DeveloperApiError(reply.error.message, reply.error.status, reply.error.code, id);
    return reply.result as DeveloperMethods[K]["output"];
  }
  async function waitForRun(runId: string, options: WaitOptions = {}) {
    const { signal: callerSignal, timeoutMs = 60000 } = options;
    const signals = [lifetime.signal];
    if (callerSignal) signals.push(callerSignal);
    if (timeoutMs !== null) signals.push(AbortSignal.timeout(validateTimeout(timeoutMs)));
    const signal = AbortSignal.any(signals);
    for (;;) {
      const run = await request("runs.get", { runId }, { signal });
      switch (run.status) {
        case "completed":
        case "cancelled":
        case "failed":
        case "interrupted":
          return run;
        case "queued":
        case "running":
        case "waiting":
          break;
        default:
          throw new Error("Unsupported run status: " + String(run.status satisfies never));
      }
      await new Promise<void>((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          reject(signal.reason);
        };
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", abort);
          resolve();
        }, 100);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
    }
  }
  async function catalogSnapshot(options?: RequestOptions) {
    const first = await request("catalog.snapshot", {}, options);
    const { actions, revision, cursor } = first;
    let next = first.nextOffset;
    while (next !== null) {
      const page = await request("catalog.snapshot", { page: { offset: next, revision } }, options);
      if (
        page.revision !== revision ||
        (page.nextOffset !== null && (page.nextOffset <= next || page.nextOffset > 99))
      )
        throw new Error("Invalid catalog continuation");
      actions.push(...page.actions);
      next = page.nextOffset;
    }
    return { actions, cursor, revision };
  }
  const events = {
    /** Start from a consistent baseline. Live replays changes since the same transaction. */
    watchStreams: async (
      options: RequestOptions & { onCheckpoint?: (cursor: string) => void } = {},
    ) => {
      const { cursor, streams } = await request("streams.snapshot", {}, options);
      const changes = await events.subscribe({ types: ["automation.event"], cursor }, options);
      return { streams, cursor, changes };
    },

    /** Latest granted stream observations and a cursor from the same transaction. */
    streamSnapshot: (options?: RequestOptions) => request("streams.snapshot", {}, options),
    /** Subscribe to event types. Pass a confirmed cursor to resume delivery. */
    subscribe: async <const K extends DeveloperEventType>(
      input: { types: readonly K[]; cursor?: string },
      subscribeOptions: RequestOptions & { onCheckpoint?: (cursor: string) => void } = {},
    ): Promise<EventSubscription<K>> => {
      lifetime.signal.throwIfAborted();
      subscribeOptions.signal?.throwIfAborted();
      if (subscriptions.size >= 8) throw new Error("At most 8 subscriptions per client");
      const id = crypto.randomUUID();
      let origin: WebSocket | undefined;
      const subscriber = eventSubscription(
        id,
        input.types,
        request,
        () => (origin ? websocket.unsubscribe(origin, id) : Promise.resolve()),
        () => {
          subscriptions.delete(id);
          origin = undefined;
        },
        subscribeOptions.signal,
        subscribeOptions.onCheckpoint,
      );
      subscriptions.set(id, subscriber);
      try {
        subscriber.start(
          await sendRequest(
            "events.subscribe",
            { ...input, subscriptionId: id },
            subscribeOptions,
            (peer) => {
              origin = peer;
            },
          ),
        );
        return subscriber.subscription;
      } catch (error) {
        if (error instanceof DeveloperApiError) subscriber.fail(error);
        else void subscriber.subscription.close();
        throw error;
      }
    },
  };
  const operations = {
    /** List operations allowed by this grant. */
    list: (options?: RequestOptions) => request("operations.list", {}, options),
    /** Get the operation schema and execution policy. */
    describe: (operation: DeveloperOperationId, options?: RequestOptions) =>
      request("operations.describe", { operation }, options),
    /** Submit an operation and return its receipt. */
    invoke: async <K extends DeveloperOperationId>(
      submission: TypedOperationSubmission<K>,
      options?: RequestOptions,
    ): Promise<OperationReceipt<K>> => {
      const operation = submission.operation;
      validateOperationFields(operation, submission.input);
      const receipt = await request(
        "operations.invoke",
        {
          ...submission,
          operation,
          input: submission.input as OperationSubmission["input"],
        },
        options,
      );
      return { ...receipt, operation };
    },
    /** Wait for the run in the receipt. Check for `completed` to read the typed result. */
    wait: async <K extends DeveloperOperationId>(
      receipt: OperationReceipt<K>,
      options?: WaitOptions,
    ): Promise<OperationRun<K>> => {
      const { runId, operation } = receipt;
      if (!runId) throw new Error("Operation receipt has no run ID");
      const run = await waitForRun(runId, options);
      if (run.operation !== operation)
        throw new Error("Operation in the receipt does not match the run");
      // The operation ID determines the result type.
      return run as OperationRun<K>;
    },
  };
  async function executeOperation<
    K extends
      | AccountRead
      | PointsOperation
      | RuntimeControl
      | TriggerControl
      | StudioInventory
      | ViewerOperation
      | "core.audience-stats"
      | "core.audience-history"
      | "core.currency-get",
  >(submission: TypedOperationSubmission<K>, options?: WaitOptions) {
    const receipt = await operations.invoke<K>(submission, options);
    const run = await operations.wait<K>(receipt, options);
    if (run.status !== "completed")
      throw Error(receipt.operation + " " + run.status + " (run " + receipt.runId + ")");
    return run.result;
  }
  return {
    connections: {
      /** Read status only for connections with explicit lifecycle event grants. */
      snapshot: (options?: RequestOptions) => request("connections.snapshot", {}, options),
      /** Replay granted automation events since the baseline, including lifecycle changes. */
      watch: async (options: RequestOptions & { onCheckpoint?: (cursor: string) => void } = {}) => {
        const snapshot = await request("connections.snapshot", {}, options);
        const changes = await events.subscribe(
          { types: ["automation.event"], cursor: snapshot.cursor },
          options,
        );
        return { ...snapshot, changes };
      },
    },
    catalog: {
      /** Read approved actions, commands and explicitly shared custom event schemas. */
      snapshot: catalogSnapshot,
      /** List only explicitly granted consumers and shared emitter fields. */
      customEvent: async (name: string, options?: RequestOptions) => {
        const { actions, revision, cursor } = await catalogSnapshot(options);
        return {
          name,
          revision,
          cursor,
          listeners: actions.flatMap((action) =>
            action.customListeners
              .filter((c) => c.name === name)
              .map((c) => ({ actionId: action.id, ...c })),
          ),
          emitters: actions.flatMap((action) =>
            action.customEvents
              .filter((c) => c.name === name)
              .map((c) => ({ actionId: action.id, ...c })),
          ),
        };
      },
      /** Resume the change journal after the snapshot. Refresh once per batch before acknowledging. */
      watch: async (options: RequestOptions & { onCheckpoint?: (cursor: string) => void } = {}) => {
        const snapshot = await catalogSnapshot(options);
        const changes = await events.subscribe(
          { types: ["catalog.changed"], cursor: snapshot.cursor },
          options,
        );
        return { ...snapshot, changes };
      },
      resume: (
        cursor: string,
        options?: RequestOptions & { onCheckpoint?: (cursor: string) => void },
      ) => events.subscribe({ types: ["catalog.changed"], cursor }, options),
    },
    apps: pairedApps(
      (options) => request("actions.list", {}, options),
      (submission) => request("actions.run", submission),
    ),
    events,
    /** Call a Developer API method with its typed input. */
    request,
    system: {
      /** List supported methods and permissions for this grant. */
      capabilities: (options?: RequestOptions) => request("system.capabilities", {}, options),
    },
    companion: {
      /** Submit a custom packet to the granted action. A companion never supplies a native actor. */
      emit: async (submission: ActionSubmission, options?: RequestOptions) => {
        const auth = await request("system.capabilities", {}, options);
        if (
          !auth.companion ||
          !auth.actionIds.includes(submission.actionId) ||
          !submission.arguments.customEvent
        )
          throw new Error("Use a paired manual action and companionEvent()");
        return request("actions.run", submission, options);
      },
      /** Check the paired grant and report backlog and delivery counters. */
      status: (options?: RequestOptions) => request("companion.status", {}, options),
      /** Run an abort-aware service only while this pairing answers health checks. */
      supervise: <T>(serve: CompanionService<T>, options?: SupervisionOptions) =>
        supervise(
          lifetime.signal,
          (signal) => request("companion.status", {}, { signal }),
          serve,
          options,
        ),
      /** Lease only the oldest command. A null command means no delivery is ready. */
      next: (options?: RequestOptions) => request("companion.next", {}, options),
      /** Confirm after recording the effect. Never acknowledge a superseded lease. */
      ack: ({ id, lease }: Pick<CompanionCommand, "id" | "lease">, options?: RequestOptions) =>
        request("companion.ack", { id, lease }, options),
    },
    variables: {
      /** Atomically read the current value only when this event is still its version. */
      readVersion: ({ data: { scope, key }, id }: VariableChange, options?: RequestOptions) =>
        request("variables.readVersion", { scope, key, eventId: id }, options),
      /** List variables in a scope that match the granted key prefix. */
      list: (scope: string, options?: RequestOptions) =>
        request("variables.list", { scope }, options),
      /** Read a variable. Check `exists` to distinguish a missing key from a null value. */
      get: (scope: string, key: string, options?: RequestOptions) =>
        request("variables.get", { scope, key }, options),
      /** Apply a variable change and return its receipt. */
      mutate: (submission: VariableMutation, options?: RequestOptions) =>
        request("variables.mutate", submission, options),
    },
    operations,
    studio: studioLookups(executeOperation),
    controls: runtimeControls(executeOperation),
    triggers: triggerControls(executeOperation),
    accounts: accountReads(executeOperation),
    viewers: viewerWorkflows(executeOperation),
    points: pointsWorkflows(executeOperation),
    audience: {
      pages: audiencePages(executeOperation),
      /** Read lifetime and current-stream participation in one authorized channel. */
      get: (viewer: DeveloperOperationInput<"core.audience-stats">, options?: WaitOptions) =>
        executeOperation(operationSubmission("core.audience-stats", viewer), options),
      /** One page of completed and current attendance. Reuse nextCursor for the same viewer. */
      history: (query: DeveloperOperationInput<"core.audience-history">, options?: WaitOptions) =>
        executeOperation(operationSubmission("core.audience-history", query), options),
    },
    currencies: {
      /** Resolve the selected viewer's spendable balance, including native earning rules. */
      get: (wallet: DeveloperOperationInput<"core.currency-get">, options?: WaitOptions) =>
        executeOperation(operationSubmission("core.currency-get", wallet), options),
    },
    actions: {
      /** List deployed manual actions allowed by this grant. */
      list: (options?: RequestOptions) => request("actions.list", {}, options),
      /** Submit a deployed action and return its receipt. */
      run: (submission: ActionSubmission, options?: RequestOptions) =>
        request("actions.run", submission, options),
    },
    requests: {
      /** Look up a receipt by the original submission request ID. */
      get: (requestId: string, options?: RequestOptions) =>
        request("requests.get", { requestId }, options),
    },
    runs: {
      /** Get the status and result of a run created by this grant. */
      get: (runId: string, options?: RequestOptions) => request("runs.get", { runId }, options),
      /** Wait for a run to finish. The default wait timeout is 60 seconds. */
      wait: waitForRun,
      /** Request cancellation of a run created by this grant. */
      cancel: (submission: DeveloperMethods["runs.cancel"]["input"], options?: RequestOptions) =>
        request("runs.cancel", submission, options),
    },
    /** Close the client and reject pending requests. */
    close: () => {
      lifetime.abort(new Error("Client closed"));
      websocket.close(lifetime.signal.reason);
    },
  };
}

/** Client returned by `createClient()`. */
export type Stream3Client = ReturnType<typeof createClient>;
