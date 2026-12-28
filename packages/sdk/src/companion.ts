// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { createClient, type Stream3Client } from "./client.js";
import {
  createCommandDelivery,
  openCommandJournal,
  type CommandConsumerOptions,
  type Delivery,
} from "./commands.js";
export type {
  CompanionCommand,
  CompanionFeed,
  CompanionStatus,
} from "./contracts/developer-types.js";
export type { CompanionService, SupervisionOptions } from "./supervise.js";
export { companionEvent, type CompanionEvent } from "./actions.js";
export { createCommandConsumer, openCommandJournal } from "./commands.js";
export type {
  CommandConsumerOptions,
  CommandEffect,
  CommandJournal,
  CommandOutcome,
  Delivery,
} from "./commands.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export interface ManagedContext {
  client: Stream3Client;
  signal: AbortSignal;
  /** Private per-installation working directory, retained across managed restarts. */
  directory: string;
  /** Consume serially until stopped. An uncertain effect pauses for operator review. */
  consume(
    options: Pick<CommandConsumerOptions, "apply" | "minimumLeaseMs" | "reconcile">,
  ): Promise<void>;
}
type Decision = "completed" | "rejected" | "retry";

/** Studio passes a short-lived local pairing over stdin. Reserve stdin and stdout
 * for this protocol. Never put credentials in command arguments or log output. */
export async function runManagedCompanion(
  serve: (context: ManagedContext) => Promise<void>,
): Promise<void> {
  const scope = new AbortController();
  const stop = () => scope.abort();
  const lines = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
  const launch = deferred<string>();
  let started = false;
  let pending: { id: string; resolve: (decision: Decision) => void } | undefined;
  const invalid = () => new Error("Start this managed companion in stream3 Apps");
  lines.on("line", (line) => {
    if (!started) {
      started = true;
      launch.resolve(line);
      return;
    }
    if (!pending || line.length > 1024) return;
    try {
      const { id, decision } = JSON.parse(line);
      if (pending.id === id && ["completed", "rejected", "retry"].includes(decision))
        pending.resolve(decision);
    } catch {
      stop();
    }
  });
  lines.on("close", () => {
    if (!started) launch.reject(invalid());
    stop();
  });
  lines.on("error", stop);
  process.once("SIGTERM", stop);
  const directory = process.cwd();
  let client: Stream3Client | undefined;
  const timeout = setTimeout(() => launch.reject(invalid()), 5000);
  try {
    const packet = await launch.promise;
    clearTimeout(timeout);
    if (packet.length > 4096) throw invalid();
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(packet);
    } catch {
      throw invalid();
    }
    if (!message || typeof message !== "object") throw invalid();
    const { version, token, url, transport } = message;
    if (
      version !== 1 ||
      typeof token !== "string" ||
      !token ||
      typeof url !== "string" ||
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(url) ||
      (transport !== "http" && transport !== "websocket")
    )
      throw invalid();
    const connection = createClient({ url, token, transport });
    client = connection;
    let reading = false;
    await connection.companion.supervise(
      async (signal, initial) => {
        async function consume(
          options: Pick<CommandConsumerOptions, "apply" | "minimumLeaseMs" | "reconcile">,
        ) {
          if (reading) throw new Error("Managed command consumer already running");
          reading = true;
          const journal = openCommandJournal(join(directory, "commands.sqlite"));
          const retry = new Map<string, number>();
          async function review(id: string, expiresAt: number | null) {
            const awaiting = deferred<Decision>();
            pending = { id, resolve: awaiting.resolve };
            const abort = () => awaiting.reject(signal.reason);
            signal.addEventListener("abort", abort, { once: true });
            try {
              signal.throwIfAborted();
              process.stdout.write(JSON.stringify({ type: "uncertain", id }) + "\n");
              const decision = await awaiting.promise;
              signal.throwIfAborted();
              if (decision === "retry" && expiresAt !== null && Date.now() < expiresAt)
                retry.set(id, expiresAt);
              else journal.finish(id, decision === "retry" ? "rejected" : decision);
              process.stdout.write(JSON.stringify({ type: "cleared", id }) + "\n");
            } finally {
              pending = undefined;
              signal.removeEventListener("abort", abort);
            }
          }
          try {
            for (const id of journal.pending()) await review(id, initial.headExpiresAt);
            const deliver = createCommandDelivery(connection.companion, {
              ...options,
              journal,
              apply(delivery, lease) {
                retry.delete(delivery.id);
                return options.apply(delivery, lease);
              },
              reconcile: async (delivery, lease) => {
                if (retry.has(delivery.id)) return "retry";
                return (await options.reconcile?.(delivery, lease)) ?? "unknown";
              },
            });
            let unresolved: Pick<Delivery, "id" | "leaseUntil"> | undefined;
            while (!signal.aborted) {
              const polledAt = Date.now();
              const { command } = await connection.companion.next({ signal });
              // An idle poll is normal during a lease. After it ends, Live
              // may have expired or exhausted the command instead of redelivering it.
              if (
                unresolved &&
                (command ? command.id !== unresolved.id : polledAt >= unresolved.leaseUntil)
              ) {
                await review(unresolved.id, null);
                unresolved = undefined;
              }
              // Retry confirms no prior effect. Live leases only the oldest
              // command, so an expired or replaced ID can no longer be retried.
              for (const [id, expiresAt] of retry) {
                if (Date.now() < expiresAt && (!command || command.id === id)) continue;
                journal.finish(id, "rejected");
                retry.delete(id);
              }
              if (!command) {
                await delay(250, undefined, { signal });
                continue;
              }
              const reconciling = unresolved !== undefined;
              unresolved = undefined;
              const result = await deliver(command, { signal });
              if (result.status !== "uncertain") continue;
              if (result.stage === "journal") throw Error("Review the command journal");
              if (
                result.stage === "effect" &&
                options.reconcile &&
                !reconciling &&
                Math.max(command.leaseUntil, Date.now()) < command.expiresAt
              ) {
                unresolved = { id: command.id, leaseUntil: command.leaseUntil };
              } else if (
                result.stage === "effect" ||
                (reconciling && result.stage === "lease" && journal.pending().includes(result.id))
              ) {
                await review(result.id, command.expiresAt);
              }
              await delay(500, undefined, { signal });
            }
          } finally {
            journal.close();
            reading = false;
          }
        }
        await serve({ client: connection, signal, directory, consume });
      },
      { signal: scope.signal },
    );
  } catch (error) {
    if (!scope.signal.aborted || !started) throw error;
  } finally {
    clearTimeout(timeout);
    client?.close();
    process.off("SIGTERM", stop);
    lines.close();
    process.stdin.pause();
  }
}

export {
  createSpeechSession,
  type SpeechProfile,
  type SpeechAudio,
  type SpeechProvider,
} from "./speech.js";
