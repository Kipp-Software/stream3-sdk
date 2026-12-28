// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { DatabaseSync } from "node:sqlite";
import type { CompanionCommand } from "./contracts/developer-types.js";
import type { RequestOptions, Stream3Client } from "./client.js";

export type CommandEffect = "completed" | "rejected";
export type Delivery = Readonly<Omit<CompanionCommand, "lease">>;
export type CommandOutcome =
  | { status: "idle" }
  | { status: CommandEffect; id: string; recovered: boolean }
  | { status: "uncertain"; id: string; stage: "lease" | "effect" | "journal" | "ack" };

export interface CommandJournal {
  /** Atomically reserve a previously unseen ID before touching the destination. */
  claim(id: string, expiresAt: number, now: number): "new" | "pending" | CommandEffect;
  finish(id: string, result: CommandEffect): void;
  pending(): string[];
  close(): void;
}

/**
 * Persist only command IDs, deadlines and decisions. Use a durable file per installation.
 * Keep unconfirmed effects for operator reconciliation, including after the host TTL.
 */
export function openCommandJournal(path: string): CommandJournal {
  const db = new DatabaseSync(path, { timeout: 1000 });
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS stream3_commands (
        id TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','completed','rejected'))
      ) STRICT;
    `);
    const prune = db.prepare(
      "DELETE FROM stream3_commands WHERE expires_at <= ? AND state <> 'pending'",
    );
    const get = db.prepare("SELECT state FROM stream3_commands WHERE id = ?");
    const insert = db.prepare(
      "INSERT INTO stream3_commands SELECT ?, ?, 'pending' WHERE (SELECT COUNT(*) FROM stream3_commands) < 4096",
    );
    const finish = db.prepare(
      "UPDATE stream3_commands SET state = ? WHERE id = ? AND state = 'pending'",
    );
    return {
      claim(id, expiresAt, now) {
        db.exec("BEGIN IMMEDIATE");
        try {
          prune.run(now);
          const existing = get.get(id);
          if (!existing && !insert.run(id, expiresAt).changes)
            throw Error("Command journal is full. Reconcile unresolved commands first.");
          db.exec("COMMIT");
          return existing ? (existing.state as "pending" | CommandEffect) : "new";
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
      finish(id, result) {
        if (result !== "completed" && result !== "rejected")
          throw Error("Record a completed or rejected command");
        if (!finish.run(result, id).changes && get.get(id)?.state !== result)
          throw Error("Command is missing or its decision conflicts");
      },
      pending: () =>
        db
          .prepare("SELECT id FROM stream3_commands WHERE state = 'pending' ORDER BY rowid")
          .all()
          .map((row) => String(row.id)),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export type CommandConsumerOptions = {
  journal: CommandJournal;
  /** Use the command ID as the destination's idempotency key. Return only a confirmed effect. */
  apply: (command: Delivery, signal: AbortSignal) => Promise<CommandEffect | "unknown">;
  /** A retry requires proof the destination skipped the previous attempt. */
  reconcile?: (
    command: Delivery,
    signal: AbortSignal,
  ) => Promise<CommandEffect | "unknown" | "retry">;
  /** Required remaining lease before beginning a new effect. Defaults to 1000 ms. */
  minimumLeaseMs?: number;
  /** Match the isolated Live clock when running deterministic tests. */
  now?: () => number;
};

/** Consume one head command at a time. Losing an ACK never repeats a recorded effect. */
export function createCommandConsumer(
  client: Pick<Stream3Client["companion"], "next" | "ack">,
  options: CommandConsumerOptions,
) {
  const deliver = createCommandDelivery(client, options);
  let busy = false;
  return async function consume(request: RequestOptions = {}): Promise<CommandOutcome> {
    if (busy) throw Error("Await the active companion delivery before consuming another");
    busy = true;
    try {
      const { command } = await client.next(request);
      return command ? await deliver(command, request) : { status: "idle" };
    } finally {
      busy = false;
    }
  };
}

/** Managed consumers check the leased ID before allowing any effect. */
export function createCommandDelivery(
  client: Pick<Stream3Client["companion"], "ack">,
  { journal, apply, reconcile, minimumLeaseMs = 1000, now = Date.now }: CommandConsumerOptions,
) {
  if (!Number.isSafeInteger(minimumLeaseMs) || minimumLeaseMs < 1)
    throw RangeError("minimumLeaseMs must be a positive integer");
  return async function deliver(
    command: CompanionCommand,
    options: RequestOptions,
  ): Promise<CommandOutcome> {
    const { id, leaseUntil, expiresAt, attempt } = command;
    const deadline = Math.min(leaseUntil, expiresAt);
    const remaining = deadline - now();
    // Do not leave a pending journal entry for a first attempt that cannot start.
    if (
      options.signal?.aborted ||
      !Number.isSafeInteger(remaining) ||
      remaining <= 0 ||
      remaining > 2_147_483_647 ||
      (attempt === 1 && remaining < minimumLeaseMs)
    )
      return { status: "uncertain", id, stage: "lease" };
    const timeout = AbortSignal.timeout(remaining);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const expired = () => signal.aborted || now() >= deadline;
    const delivery = Object.freeze({
      id,
      attempt,
      leaseUntil,
      expiresAt,
      createdAt: command.createdAt,
      feed: command.feed,
      value: command.value,
    });
    let state: ReturnType<CommandJournal["claim"]>;
    try {
      state = journal.claim(id, expiresAt, now());
    } catch {
      return { status: "uncertain", id, stage: "journal" };
    }
    const recovered = state !== "new" || attempt > 1;
    if (state === "new" || state === "pending") {
      if (expired()) return { status: "uncertain", id, stage: "lease" };
      let decision: CommandEffect | "unknown" | "retry";
      try {
        decision = recovered ? ((await reconcile?.(delivery, signal)) ?? "unknown") : "retry";
        if (decision === "retry") {
          if (expired() || deadline - now() < minimumLeaseMs)
            return { status: "uncertain", id, stage: "lease" };
          decision = await apply(delivery, signal);
        }
      } catch {
        return { status: "uncertain", id, stage: "effect" };
      }
      if (decision !== "completed" && decision !== "rejected")
        return { status: "uncertain", id, stage: "effect" };
      try {
        journal.finish(id, decision);
      } catch {
        return { status: "uncertain", id, stage: "journal" };
      }
      state = decision;
    }
    if (expired()) return { status: "uncertain", id, stage: "lease" };
    try {
      await client.ack(command, { signal });
    } catch {
      return { status: "uncertain", id, stage: "ack" };
    }
    return { status: state, id, recovered };
  };
}
