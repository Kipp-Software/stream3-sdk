// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
export type DeviceIdentity = { kind: string; id: string; name: string };
export type DeviceTransition<T> = { state: "connected" | "disconnected"; device: Readonly<T> };

/** One adapter owns discovery. Publish complete snapshots only. Names are labels and never establish identity. */
export function deviceInventory<T extends DeviceIdentity>(
  start: (publish: (devices: Iterable<T>) => void, signal: AbortSignal) => void,
) {
  type Listener = {
    filter: (device: Readonly<T>) => boolean;
    event: (event: DeviceTransition<T>) => void;
    initial: (devices: readonly Readonly<T>[]) => void;
    error: (error: unknown) => void;
  };
  const listeners = new Set<Listener>();
  // A label or capability change can move the same target into or out of a filter.
  const visible = new Map<Listener, Map<string, Readonly<T>>>();
  const project = (listener: Listener, items: Map<string, Readonly<T>>) => {
    const result = new Map<string, Readonly<T>>();
    for (const [id, item] of items) if (listener.filter(item)) result.set(id, item);
    return result;
  };
  let previous: Map<string, Readonly<T>> | undefined, owner: AbortController | undefined;
  const detach = (listener: Listener) => {
    visible.delete(listener);
    if (!listeners.delete(listener) || listeners.size) return;
    const running = owner;
    owner = undefined;
    previous = undefined;
    running?.abort();
  };
  const subscribe = (listener: Listener) => {
    if (listeners.size >= 64 || listeners.has(listener))
      throw Error("Choose a new device subscription within the 64-listener limit");
    listeners.add(listener);
    const close = () => detach(listener);
    try {
      if (previous) {
        const items = project(listener, previous);
        visible.set(listener, items);
        listener.initial([...items.values()]);
      }
      if (!owner) {
        const session = new AbortController();
        owner = session;
        let dispatching = false;
        start((devices) => {
          if (session.signal.aborted) return;
          if (dispatching) throw Error("Serialize device inventories");
          const next = new Map<string, Readonly<T>>();
          for (const device of devices) {
            const key = JSON.stringify([device.kind, device.id]);
            if (
              ![device.id, device.kind, device.name].every(
                (value) => typeof value === "string" && value.trim().length > 0,
              ) ||
              next.has(key) ||
              next.size >= 2048
            )
              throw Error("Incomplete, ambiguous or oversized device inventory");
            next.set(key, Object.freeze({ ...device }));
          }
          previous = next;
          dispatching = true;
          try {
            for (const subscriber of [...listeners]) {
              try {
                if (!listeners.has(subscriber)) continue;
                const prior = visible.get(subscriber);
                const current = project(subscriber, next);
                if (!listeners.has(subscriber)) continue;
                visible.set(subscriber, current);
                if (!prior) subscriber.initial([...current.values()]);
                else {
                  for (const [id, device] of prior)
                    if (listeners.has(subscriber) && !current.has(id))
                      subscriber.event({ state: "disconnected", device });
                  for (const [id, device] of current)
                    if (listeners.has(subscriber) && !prior.has(id))
                      subscriber.event({ state: "connected", device });
                }
              } catch (error) {
                detach(subscriber);
                queueMicrotask(() => subscriber.error(error));
              }
            }
          } finally {
            dispatching = false;
          }
        }, session.signal);
      }
      return { close };
    } catch (error) {
      close();
      throw error;
    }
  };
  return {
    subscribe,
    /** Resolve the current row by stable adapter identity. Never substitute a similarly named target. */
    resolve(target: Pick<DeviceIdentity, "kind" | "id">) {
      return previous?.get(JSON.stringify([target.kind, target.id]));
    },
    /** One connection lifetime and one physical address per binding. */
    bindButton(options: DeviceButtonOptions<T>) {
      const { kind, id, control, signal, holdMs, allowed, event, error } = options;
      const key = JSON.stringify([kind, id]);
      if (!control.trim() || !Number.isSafeInteger(holdMs) || holdMs < 1 || holdMs > 60_000)
        throw Error("Choose a control and a hold time of 1 to 60,000 milliseconds");
      const device = previous?.get(key);
      if (!device) throw Error("The selected device is disconnected. Refresh the inventory first.");
      if (signal.aborted || allowed(device) !== true)
        throw Error("Approve this device before binding its controls");
      let pressed = false,
        closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", close);
        subscription.close();
        if (pressed) {
          pressed = false;
          try {
            event({ phase: "cancel", control, device });
          } catch (cause) {
            error(cause);
          }
        }
      };
      const current = () => {
        if (closed) return undefined;
        const row = previous?.get(key);
        try {
          if (row && !signal.aborted && allowed(row) === true && !closed) return row;
        } catch (cause) {
          close();
          error(cause);
          return undefined;
        }
        close();
        return undefined;
      };
      const subscription = subscribe({
        filter: (row) => row.kind === kind && row.id === id && allowed(row) === true,
        initial: () => {},
        event: close,
        error: (cause) => {
          close();
          error(cause);
        },
      });
      signal.addEventListener("abort", close, { once: true });
      const send = (phase: "press" | "hold" | "release", row: Readonly<T>) => {
        try {
          event({ phase, control, device: row });
        } catch (cause) {
          close();
          error(cause);
        }
      };
      return {
        close,
        current,
        /** Feed observed edges from this connection only. OS key repeats and stray releases are ignored. */
        input(edge: { kind: string; id: string; control: string; state: "down" | "up" }) {
          if (
            edge.kind !== kind ||
            edge.id !== id ||
            edge.control !== control ||
            !(edge.state === "down" || edge.state === "up")
          )
            return false;
          const row = current();
          if (!row || pressed === (edge.state === "down")) return false;
          pressed = !pressed;
          if (!pressed) {
            clearTimeout(timer);
            send("release", row);
          } else {
            timer = setTimeout(() => {
              const live = current();
              if (live && pressed) send("hold", live);
            }, holdMs);
            send("press", row);
          }
          return true;
        },
      };
    },
    get subscribers() {
      return listeners.size;
    },
  };
}

export type DeviceButtonOptions<T extends DeviceIdentity> = {
  kind: string;
  id: string;
  control: string;
  holdMs: number;
  /** Abort when the owner revokes, the adapter disconnects, or the plugin stops. */
  signal: AbortSignal;
  allowed: (device: Readonly<T>) => boolean;
  event: (value: {
    phase: "press" | "hold" | "release" | "cancel";
    device: Readonly<T>;
    control: string;
  }) => void;
  error: (cause: unknown) => void;
};

/** Preflight for stream3 global keyboard and mouse actions. This does not open a hook or request access. */
export function desktopInputStatus(target: {
  platform: string;
  arch: string;
  session?: "x11" | "wayland" | "headless";
  permission: "granted" | "denied" | "unknown";
  nativeAvailable?: boolean;
}): {
  status: "ready" | "unsupported" | "permission" | "unavailable" | "unknown";
  message: string;
} {
  const { platform, arch, session, permission, nativeAvailable } = target;
  if (
    !(
      (platform === "darwin" && arch === "arm64") ||
      ((platform === "win32" || platform === "linux") && arch === "x64")
    )
  )
    return {
      status: "unsupported",
      message:
        "Use macOS 13.5+ on Apple silicon, Windows 10 22H2 or 11 x64, or a supported x64 Linux desktop.",
    };
  if (platform === "linux" && session !== "x11")
    return {
      status: session ? "unavailable" : "unknown",
      message: "Global input requires an X11 desktop. Use registered shortcuts on Wayland.",
    };
  if (nativeAvailable === false)
    return {
      status: "unavailable",
      message:
        platform === "linux"
          ? "Check the X11, Xrandr, Xtst and Xt runtime libraries."
          : "Check the stream3 desktop installation.",
    };
  if (permission !== "granted")
    return {
      status: permission === "unknown" ? "unknown" : "permission",
      message:
        platform === "darwin"
          ? "Check stream3 Accessibility access in macOS System Settings."
          : "Check the desktop session and the owner's global input consent.",
    };
  if (nativeAvailable !== true)
    return {
      status: "unknown",
      message: "Check the native input adapter before requesting global input.",
    };
  return {
    status: "ready",
    message: "The supplied checks passed. Recheck permission before each use.",
  };
}
