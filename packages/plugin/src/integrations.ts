// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/// <reference lib="esnext.disposable" preserve="true" />

/** Values accepted at the connector boundary. Convert dates and rich objects explicitly. */
export type ProjectionValue =
  | null
  | boolean
  | number
  | string
  | readonly ProjectionValue[]
  | { readonly [field: string]: ProjectionValue };
type Immutable<T> = ProjectionValue extends T
  ? ProjectionValue
  : T extends object
    ? { readonly [K in keyof T]: Immutable<T[K]> }
    : T;

/** Relay adapters run in a trusted connector process. Only the projected data crosses the installation boundary. */
export type Connection = Readonly<{
  provider: string;
  account: string;
  authorization: string;
  channel: string;
}>;
export type Integration<
  Settings,
  Packet,
  Payload extends ProjectionValue,
  Actions extends Record<string, (input: never, signal: AbortSignal) => Promise<unknown>>,
> = {
  provider: string;
  settings: (raw: unknown) => Settings;
  permissions: readonly string[];
  test: (settings: Settings, signal: AbortSignal) => Promise<void>;
  actions: Actions;
  normalize: (packet: Packet) => Projection<Payload> | undefined;
};
export type Projection<T extends ProjectionValue> = {
  id: string;
  type: string;
  payload: T;
  occurredAt?: number;
};
export function defineIntegration<
  S,
  I,
  O extends ProjectionValue,
  A extends Record<string, (input: never, signal: AbortSignal) => Promise<unknown>>,
>(definition: Integration<S, I, O, A>) {
  if (
    !/^[a-z][a-z0-9.-]{1,63}$/.test(definition.provider) ||
    new Set(definition.permissions).size !== definition.permissions.length
  )
    throw Error("Choose a provider ID and distinct permission names");
  return Object.freeze(definition);
}
export type Delivery<T extends ProjectionValue> = Readonly<
  Omit<Projection<T>, "payload"> & {
    payload: Immutable<T>;
    sequence: number;
    cursor: string;
    version: 1;
    observedAt: number;
    origin: "relay";
    provider: string;
    account: string;
    channel: string;
  }
>;
type Admission = "accepted" | "duplicate" | "filtered" | "full" | "closed";
type Adapter<Packet, Payload extends ProjectionValue> = {
  normalize: (packet: Packet) => Projection<Payload> | undefined;
  start: (publish: (packet: Packet) => Admission, signal: AbortSignal) => void;
};
type Options = {
  capacity?: number;
  bytes?: number;
  policy?: "ordered" | "chat" | "snapshot";
  clock?: () => number;
};
type Reader = { cursor: number; offered: number; wake: () => void; authorized: () => boolean };
/** Snapshot once at admission. Never freeze a producer-owned object or call its conversion hooks. */
function snapshot<T extends ProjectionValue>(value: T): Immutable<T> {
  const ancestors = new Set<object>();
  function copy(item: unknown): ProjectionValue {
    if (item === null || typeof item === "string" || typeof item === "boolean") return item;
    if (typeof item === "number" && Number.isFinite(item)) return item;
    if (typeof item !== "object")
      throw new TypeError("Use JSON values and finite numbers in a projection");
    const array = Array.isArray(item);
    const prototype = Object.getPrototypeOf(item);
    if (
      array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
    )
      throw new TypeError("Project plain JSON objects and arrays");
    if (ancestors.has(item) || ancestors.size >= 64)
      throw new TypeError("Use acyclic projection data up to 64 levels deep");
    ancestors.add(item);
    const fields: [string, ProjectionValue][] = [];
    for (const key of Reflect.ownKeys(item)) {
      if (array && key === "length") continue;
      const field = Object.getOwnPropertyDescriptor(item, key)!;
      if (typeof key !== "string" || !field.enumerable || !("value" in field))
        throw new TypeError("Projections require visible JSON data fields");
      if (array && key !== String(fields.length)) throw new TypeError("Project dense JSON arrays");
      fields.push([key, copy(field.value)]);
    }
    if (array && fields.length !== item.length) throw new TypeError("Project dense JSON arrays");
    ancestors.delete(item);
    return Object.freeze(array ? fields.map(([, entry]) => entry) : Object.fromEntries(fields));
  }
  return copy(value) as Immutable<T>;
}
/** One instance per adapter version and delivery class. Authorization IDs refer to vault grants, never tokens.
 * The journal retains immutable projections only. Consumers store the cursor after committing effects.
 * Ordered saturation rejects admission so the transport can pause or retry. Chat readers see an explicit gap.
 */
export function createIntake<Packet, Payload extends ProjectionValue>(
  open: (connection: Connection) => Adapter<Packet, Payload>,
  { capacity = 1024, bytes = 4 * 1024 * 1024, policy = "ordered", clock = Date.now }: Options = {},
) {
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    capacity > 50000 ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1024 ||
    bytes > 64 * 1024 * 1024
  )
    throw Error("Choose 1–50000 entries and 1 KiB–64 MiB per connection");
  function create(connection: Connection) {
    const adapter = open(connection),
      controller = new AbortController();
    const readers = new Set<Reader>(),
      recent = new Set<string>();
    const rows = new Map<number, { delivery: Delivery<Payload>; size: number }>();
    const epoch = crypto.randomUUID();
    let head = 0,
      floor = 0,
      size = 0,
      rejected = 0,
      highWater = 0;
    const cursor = (index: number) => epoch + ":" + index;
    const publish = (packet: Packet): Admission => {
      if (controller.signal.aborted) return "closed";
      const item = adapter.normalize(packet);
      if (!item) return "filtered";
      if (
        typeof item.id !== "string" ||
        !item.id ||
        item.id.length > 256 ||
        typeof item.type !== "string" ||
        !item.type ||
        item.type.length > 128 ||
        (item.occurredAt !== undefined && !Number.isSafeInteger(item.occurredAt))
      )
        throw Error("Supply a stable event ID, event type and valid provider time");
      if (recent.has(item.id)) return "duplicate";
      const sequence = head + 1;
      const delivery: Delivery<Payload> = Object.freeze({
        id: item.id,
        type: item.type,
        occurredAt: item.occurredAt,
        payload: snapshot(item.payload),
        origin: "relay",
        provider: connection.provider,
        account: connection.account,
        channel: connection.channel,
        version: 1,
        sequence,
        cursor: cursor(sequence),
        observedAt: clock(),
      });
      const length = new TextEncoder().encode(JSON.stringify(delivery)).byteLength;
      const reject = () => {
        rejected++;
        return "full" as const;
      };
      if (length > Math.min(bytes, 65536)) return reject();
      while (
        rows.size >= capacity ||
        size + length > bytes ||
        (policy === "snapshot" && rows.size > 0)
      ) {
        if (policy === "ordered") {
          for (const reader of readers)
            if (reader.cursor <= floor && reader.authorized()) return reject();
          // A failed authorization can close the last reader and clear the journal.
          if (controller.signal.aborted) return "closed";
        }
        const old = rows.get(++floor)!;
        size -= old.size;
        rows.delete(floor);
      }
      head = sequence;
      recent.add(item.id);
      if (recent.size > capacity * 2) recent.delete(recent.values().next().value!);
      rows.set(head, { delivery, size: length });
      size += length;
      highWater = Math.max(highWater, rows.size);
      for (const reader of readers) reader.wake();
      return "accepted";
    };
    return {
      controller,
      readers,
      rows,
      cursor,
      start: () => adapter.start(publish, controller.signal),
      metrics: () => ({
        head,
        floor,
        bytes: size,
        depth: rows.size,
        rejected,
        highWater,
        subscribers: readers.size,
      }),
    };
  }
  const sessions = new Map<string, ReturnType<typeof create>>();
  function subscribe<T>(
    connection: Connection,
    grant: {
      authorized: () => boolean;
      project: (delivery: Delivery<Payload>) => T | undefined;
      /** Abort immediately on grant withdrawal, including while no packets arrive. */
      signal?: AbortSignal;
      /** Notifications run serially per reader. Drain pages while more is true. */
      notify?: () => void | Promise<void>;
      /** Reader failures close this reader only. Errors in the observer are contained. */
      onError?: (cause: unknown) => void | Promise<void>;
      cursor?: string;
    },
  ) {
    const { provider, account, authorization, channel } = connection;
    const identity = [provider, account, authorization, channel];
    if (
      !identity.every((s) => typeof s === "string" && s.length > 0 && s.length <= 256) ||
      grant.signal?.aborted ||
      !grant.authorized()
    )
      throw Error("Select an authorized connection");
    const key = JSON.stringify(identity);
    const existing = sessions.get(key);
    if (!existing && sessions.size >= 64) throw Error("Connection limit reached");
    const session =
      existing ?? create(Object.freeze({ provider, account, authorization, channel }));
    if (session.readers.size >= 128) throw Error("Subscriber limit reached");
    const { head } = session.metrics();
    let checkpoint = head;
    if (grant.cursor !== undefined) {
      const index = Number(grant.cursor.split(":")[1]);
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index > head ||
        grant.cursor !== session.cursor(index)
      )
        throw Error("Replay epoch changed. Resynchronize before subscribing.");
      checkpoint = index;
    }
    let scheduled = false,
      pending = false,
      closed = false;
    function failReader(cause: unknown) {
      if (closed) return;
      close();
      // Observer failures must never unwind the transport or another subscriber.
      if (grant.onError)
        void Promise.resolve()
          .then(() => grant.onError?.(cause))
          .catch(() => {});
    }
    function allowed() {
      if (closed) return false;
      try {
        return grant.authorized();
      } catch (cause) {
        failReader(cause);
        return false;
      }
    }
    const reader: Reader = {
      cursor: checkpoint,
      offered: checkpoint,
      authorized: allowed,
      wake() {
        if (!grant.notify || closed) return;
        pending = true;
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(async () => {
          try {
            while (pending && !closed) {
              pending = false;
              if (!allowed()) return close();
              await grant.notify?.();
            }
          } catch (error) {
            failReader(error);
          } finally {
            scheduled = false;
          }
        });
      },
    };
    session.readers.add(reader);
    function close() {
      if (closed) return;
      closed = true;
      grant.signal?.removeEventListener("abort", close);
      session.readers.delete(reader);
      if (!session.readers.size) {
        sessions.delete(key);
        session.controller.abort();
        session.rows.clear();
      }
    }
    grant.signal?.addEventListener("abort", close, { once: true });
    const check = () => {
      if (!allowed()) {
        close();
        throw Error("Subscription closed or revoked");
      }
    };
    if (grant.signal?.aborted) {
      close();
      throw Error("Grant revoked");
    }
    if (!existing) {
      sessions.set(key, session);
      try {
        session.start();
      } catch (e) {
        close();
        throw e;
      }
    }
    if (checkpoint < head) reader.wake();
    return {
      read(limit = 64) {
        check();
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 64)
          throw Error("Use pages of 1–64 events");
        const { floor, head } = session.metrics();
        const events: { id: string; sequence: number; cursor: string; data: T }[] = [];
        let position = reader.cursor;
        const gap =
          position < floor && policy !== "snapshot" ? { from: position + 1, to: floor } : null;
        if (gap) position = floor;
        else {
          if (policy === "snapshot") position = Math.max(position, floor);
          const end = Math.min(head, position + limit);
          while (position < end) {
            const { delivery } = session.rows.get(++position)!;
            let data: T | undefined;
            try {
              data = grant.project(delivery);
            } catch (error) {
              failReader(error);
              throw error;
            }
            if (data !== undefined)
              events.push({ id: delivery.id, sequence: position, cursor: delivery.cursor, data });
          }
        }
        check();
        reader.offered = position;
        return { events, gap, cursor: session.cursor(position), more: position < head };
      },
      acknowledge(cursor: string) {
        check();
        if (session.cursor(reader.offered) !== cursor)
          throw Error("Acknowledge the last page after committing its effects");
        reader.cursor = reader.offered;
      },
      metrics() {
        check();
        const current = session.metrics();
        return {
          ...current,
          lag: current.head - reader.cursor,
          cursor: session.cursor(reader.cursor),
        };
      },
      close,
      [Symbol.dispose]: close,
    };
  }
  return {
    subscribe,
    get connections() {
      return sessions.size;
    },
  };
}

/** Owner supplies an authorized request function, so credentials never enter the projected results. */
export async function* pages<T>(
  request: (
    cursor: string | undefined,
    signal: AbortSignal,
  ) => Promise<{ items: T[]; next?: string }>,
  signal: AbortSignal,
  maximum = 100,
) {
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 1000)
    throw Error("Choose 1–1000 pages");
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let i = 0; i < maximum; i++) {
    signal.throwIfAborted();
    const page = await request(cursor, signal);
    signal.throwIfAborted();
    if (page.items.length > 1000)
      throw Error("Reduce the provider page size to 1000 items or fewer");
    yield page.items;
    if (!page.next) return;
    if (seen.has(page.next)) throw Error("Repeated provider cursor");
    seen.add(page.next);
    cursor = page.next;
  }
  throw Error("Pagination budget exhausted");
}
export async function poll(
  request: (signal: AbortSignal) => Promise<{ retryAfterMs?: number } | void>,
  intervalMs: number,
  signal: AbortSignal,
) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 250 || intervalMs > 86400000)
    throw Error("Choose a polling interval from 250 ms to one day");
  const { setTimeout: sleep } = await import("node:timers/promises");
  while (!signal.aborted) {
    const result = await request(signal);
    const wait = Math.max(intervalMs, result?.retryAfterMs ?? 0);
    if (!Number.isSafeInteger(wait) || wait > 2147483647) throw Error("Invalid retry interval");
    await sleep(wait, undefined, { signal }).catch((error) => {
      if (!signal.aborted) throw error;
    });
  }
}

/** Trusted adapters supply the provider flow and an OS/private vault. The reviewed
 * scope set and account must still match when refreshed credentials are stored. */
export type Authorization = {
  account: string;
  permissions: readonly string[];
  expiresAt: number | null;
  access: string;
  refresh?: string;
};
export type CredentialVault = {
  read: () => Promise<Authorization | null>;
  replace: (credential: Authorization | null) => Promise<void>;
};
export function authorizeConnection(
  connection: Connection,
  permissions: readonly string[],
  vault: CredentialVault,
  refresh: (prior: Authorization, signal: AbortSignal) => Promise<Authorization>,
) {
  const reviewed = new Set(permissions),
    owner = connection.account;
  const lifetime = new AbortController();
  let inFlight: Promise<Authorization> | undefined;
  let writing = Promise.resolve();
  function validate(value: Authorization) {
    if (
      value.account !== owner ||
      !value.access ||
      value.permissions.some((scope) => !reviewed.has(scope)) ||
      value.permissions.length !== reviewed.size ||
      new Set(value.permissions).size !== reviewed.size ||
      (value.expiresAt !== null &&
        (!Number.isSafeInteger(value.expiresAt) || value.expiresAt <= Date.now()))
    )
      throw Error("Reconnect with the reviewed account and exact permissions");
    return value;
  }
  function save(value: Authorization) {
    lifetime.signal.throwIfAborted();
    const checked = validate(structuredClone(value));
    writing = writing
      .catch(() => {})
      .then(() => {
        lifetime.signal.throwIfAborted();
        return vault.replace(checked);
      });
    return writing.then(() => {
      lifetime.signal.throwIfAborted();
      return checked;
    });
  }
  async function current() {
    lifetime.signal.throwIfAborted();
    const stored = await vault.read();
    lifetime.signal.throwIfAborted();
    if (!stored || stored.account !== owner) throw Error("Authorize this account first");
    validate({ ...stored, expiresAt: null });
    if (stored.expiresAt === null || stored.expiresAt > Date.now() + 30000) return validate(stored);
    if (!stored.refresh) throw Error("Renew this connection before continuing");
    return save(await refresh(stored, lifetime.signal));
  }
  return {
    async connect(
      flow: "api-key" | "oauth" | "device",
      obtain: (flow: "api-key" | "oauth" | "device", signal: AbortSignal) => Promise<Authorization>,
    ) {
      lifetime.signal.throwIfAborted();
      if (inFlight) throw Error("Connection busy");
      inFlight = obtain(flow, lifetime.signal)
        .then(save)
        .finally(() => {
          inFlight = undefined;
        });
      await inFlight;
    },
    async use<T>(request: (token: string, signal: AbortSignal) => Promise<T>) {
      inFlight ??= current().finally(() => {
        inFlight = undefined;
      });
      const { access } = await inFlight;
      lifetime.signal.throwIfAborted();
      const result = await request(access, lifetime.signal);
      lifetime.signal.throwIfAborted();
      return result;
    },
    disconnect() {
      lifetime.abort();
      writing = writing.catch(() => {}).then(() => vault.replace(null));
      return writing;
    },
  };
}

/** One acknowledged packet at a time. The adapter owns authenticating the
 * socket or HTTP stream and mapping protocol-specific resume IDs. */
export async function consumeStream<T>(
  connect: (
    after: string | undefined,
    signal: AbortSignal,
  ) => Promise<AsyncIterable<{ id: string; data: T }>>,
  accept: (data: T) => Admission,
  signal: AbortSignal,
  options: { cursor?: string; retries?: number; retryable: (cause: unknown) => boolean },
) {
  const { setTimeout: sleep } = await import("node:timers/promises");
  let cursor = options.cursor,
    attempt = 0;
  const max = options.retries ?? 5;
  if (!Number.isSafeInteger(max) || max < 0 || max > 10) throw Error("Choose 0–10 reconnects");
  while (!signal.aborted) {
    try {
      const stream = await connect(cursor, signal);
      for await (const item of stream) {
        signal.throwIfAborted();
        if (!item.id || item.id.length > 256) throw Error("Invalid stream cursor");
        const result = accept(item.data);
        if (result === "closed" || result === "full") return { status: result, cursor };
        cursor = item.id;
      }
      return { status: "ended" as const, cursor };
    } catch (error) {
      if (signal.aborted) break;
      if (attempt >= max || !options.retryable(error)) throw error;
      await sleep(250 * 2 ** attempt++, undefined, { signal }).catch((e) => {
        if (!signal.aborted) throw e;
      });
    }
  }
  return { status: "closed" as const, cursor };
}

/** Authenticate the exact body before parsing it. The verifier also owns
 * timestamp validation and the provider-specific signature or token scheme. */
export async function acceptWebhook<T>(
  body: Uint8Array,
  verify: (bytes: Uint8Array) => Promise<boolean>,
  parse: (bytes: Uint8Array) => T,
  admit: (item: T) => Admission,
) {
  if (body.byteLength > 1024 * 1024) throw Error("Webhook exceeds 1 MiB");
  const bytes = Uint8Array.from(body);
  if (!(await verify(bytes))) throw Error("Webhook authentication failed");
  return admit(parse(bytes));
}

/** Pass a fetch response from the reviewed origin. Each replayable SSE event
 * needs its own ID. A partial event at EOF is deliberately never committed. */
export async function* serverSentEvents(response: Response, signal: AbortSignal) {
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/event-stream"
  ) {
    await response.body?.cancel();
    throw Error("Expected an event stream");
  }
  const input = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const stop = () => {
    void input.cancel().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  let partial = "",
    id = "",
    event = "message",
    bytes = 0;
  let skipLF = false;
  const lines: string[] = [];
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await input.read();
      signal.throwIfAborted();
      if (done) {
        decoder.decode();
        return;
      }
      let start = 0;
      for (let i = 0; i < value.byteLength; i++) {
        if (skipLF) {
          skipLF = false;
          if (value[i] === 10) {
            start = i + 1;
            continue;
          }
        }
        if (++bytes > 65536) throw Error("SSE event exceeds 64 KiB");
        if (value[i] !== 10 && value[i] !== 13) continue;
        skipLF = value[i] === 13;
        const line = partial + decoder.decode(value.subarray(start, i));
        partial = "";
        start = i + 1;
        if (!line) {
          if (lines.length) {
            if (!id || id.length > 256) throw Error("Missing or invalid SSE replay ID");
            yield { id, data: { event, text: lines.join("\n") } };
            signal.throwIfAborted();
          }
          lines.length = 0;
          id = "";
          event = "message";
          bytes = 0;
          continue;
        }
        const separator = line.indexOf(":");
        const key = separator === -1 ? line : line.slice(0, separator);
        const content = separator === -1 ? "" : line.slice(separator + 1).replace(/^ /, "");
        if (key === "data") lines.push(content);
        if (key === "id" && !content.includes("\0")) id = content;
        if (key === "event") event = content || "message";
      }
      partial += decoder.decode(value.subarray(start), { stream: true });
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await input.cancel().catch(() => {});
    input.releaseLock();
  }
}

/** Own a text socket until cancellation, EOF or backpressure. Reconnect from
 * consumeStream's acknowledged cursor on abnormal close or overflow. */
export async function* socketEvents<T>(
  socket: WebSocket,
  decode: (text: string) => { id: string; data: T } | undefined,
  signal: AbortSignal,
  capacity = 32,
) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 128)
    throw Error("Use a socket buffer of 1–128 messages");
  const buffer: string[] = [];
  let wake: (() => void) | undefined,
    ended = false,
    failure: Error | undefined;
  const stop = (error?: Error) => {
    if (ended) return;
    ended = true;
    failure = error;
    wake?.();
  };
  const closed = (e: CloseEvent) =>
    stop(e.wasClean && e.code === 1000 ? undefined : Error("Socket disconnected"));
  const failed = () => stop(Error("Socket failed"));
  const abort = () => stop();
  const packet = (e: MessageEvent) => {
    if (ended) return;
    if (
      typeof e.data !== "string" ||
      e.data.length > 65536 ||
      new TextEncoder().encode(e.data).byteLength > 65536
    )
      return stop(Error("Expected a text packet up to 64 KiB"));
    if (buffer.length >= capacity)
      return stop(Error("Socket buffer full. Resume from the last accepted cursor."));
    buffer.push(e.data);
    wake?.();
  };
  socket.addEventListener("message", packet);
  socket.addEventListener("close", closed);
  socket.addEventListener("error", failed);
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (socket.readyState >= 2) failed();
    while (!signal.aborted) {
      if (buffer.length) {
        const item = decode(buffer.shift()!);
        if (item) yield item;
      } else if (ended) {
        if (failure) throw failure;
        return;
      } else
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
    }
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener("abort", abort);
    socket.removeEventListener("message", packet);
    socket.removeEventListener("close", closed);
    socket.removeEventListener("error", failed);
    socket.close();
  }
}

/** Only trusted connector code receives these callbacks. Connect with the reviewed
 * account and pass transport-specific credentials through authorizeConnection.use. */
export type SourceStrategy<Packet> =
  | {
      kind: "stream";
      after?: string;
      retries?: number;
      retryable: (error: unknown) => boolean;
      open: (
        after: string | undefined,
        signal: AbortSignal,
      ) => Promise<AsyncIterable<{ id: string; data: Packet }>>;
    }
  | {
      kind: "poll";
      intervalMs: number;
      read: (signal: AbortSignal) => Promise<{ packets: readonly Packet[]; retryAfterMs?: number }>;
    }
  | {
      kind: "webhook";
      verify: (body: Uint8Array) => Promise<boolean>;
      parse: (body: Uint8Array) => Packet;
      /** Hold the transport until abort, draining accepted work before returning. */
      listen: (
        receive: (body: Uint8Array) => Promise<Admission>,
        signal: AbortSignal,
      ) => Promise<void>;
    };
export type AdapterState =
  | { status: "checking" | "ready" | "closed" | "failed" }
  | { status: "ended" | "full"; after?: string };

/** A single strategy per compatible source. Terminal states require an explicit
 * close and reopen after consuming admitted packets. The observer is trusted
 * connector code and never receives credentials or raw transport failures. */
export function createAdapterIntake<Packet, Payload extends ProjectionValue>(
  open: (connection: Connection) => {
    probe: (signal: AbortSignal) => Promise<void>;
    normalize: Adapter<Packet, Payload>["normalize"];
    strategy: SourceStrategy<Packet>;
    observe: (state: AdapterState) => void;
  },
  options?: Options,
) {
  return createIntake<Packet, Payload>((connection) => {
    const { probe, normalize, strategy, observe } = open(connection);
    return {
      normalize,
      start(publish, signal) {
        const active = new AbortController();
        const scope = AbortSignal.any([signal, active.signal]);
        const closed = () => observe({ status: "closed" });
        signal.addEventListener("abort", closed, { once: true });
        async function run(): Promise<AdapterState> {
          observe({ status: "checking" });
          scope.throwIfAborted();
          await probe(scope);
          scope.throwIfAborted();
          observe({ status: "ready" });
          scope.throwIfAborted();
          const admit = (data: Packet): Admission => (scope.aborted ? "closed" : publish(data));
          switch (strategy.kind) {
            case "stream": {
              const result = await consumeStream(strategy.open, admit, scope, {
                cursor: strategy.after,
                retries: strategy.retries,
                retryable: strategy.retryable,
              });
              return result.status === "closed"
                ? { status: "closed" }
                : { status: result.status, after: result.cursor };
            }
            case "poll": {
              const selected = strategy;
              let full = false;
              await poll(
                async (signal) => {
                  const page = await selected.read(signal);
                  signal.throwIfAborted();
                  if (page.packets.length > 1000) throw Error("Reduce poll size to 1000 packets");
                  for (const packet of page.packets) {
                    if (admit(packet) === "full") {
                      full = true;
                      active.abort();
                      return;
                    }
                  }
                  return { retryAfterMs: page.retryAfterMs };
                },
                selected.intervalMs,
                scope,
              );
              return { status: full ? "full" : "closed" };
            }
            case "webhook": {
              const selected = strategy;
              await selected.listen((body) => {
                scope.throwIfAborted();
                return acceptWebhook(body, selected.verify, selected.parse, admit);
              }, scope);
              return { status: "ended" };
            }
          }
        }
        const finish = (state: AdapterState) => {
          signal.removeEventListener("abort", closed);
          active.abort();
          if (!signal.aborted) observe(state);
        };
        void run().then(finish, () => finish({ status: "failed" }));
      },
    };
  }, options);
}
