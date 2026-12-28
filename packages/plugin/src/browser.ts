// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { ComponentAssetName, SlotAssetName } from "./assets.js";
import type { SettingValue, SettingValues } from "./settings.js";

export type CurrencyDelivery = Readonly<{ id: string; name: string; at: number; balance: number }>;

/** Guard an automation-state value before rendering a native purchase or a preview sample. */
export function isCurrencyDelivery(value: unknown): value is CurrencyDelivery {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { id, name, at, balance } = value as Partial<CurrencyDelivery>;
  return (
    typeof id === "string" &&
    id.length > 0 &&
    typeof name === "string" &&
    name.length > 0 &&
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at >= 0 &&
    typeof balance === "number" &&
    Number.isSafeInteger(balance) &&
    balance >= 0
  );
}

/** Properties are read-only. Change them in the overlay editor. */
export type ComponentProperties = Readonly<Record<string, string | number | boolean>>;
/** Replace the entire page on each new cursor. Missing IDs were removed or aged out. */
export type ChatWindow = {
  readonly cursor: string;
  readonly messages: readonly ChatLine[];
  readonly retainedIds: readonly string[];
  readonly trimmed: boolean;
};
import type { ChatNamePaint } from "../generated/compiler.mjs";
export type { ChatNamePaint };
export type ChatLine = {
  readonly namePaint?: ChatNamePaint;
  readonly id: string;
  readonly provider: "twitch" | "youtube" | "kick";
  readonly timestamp: number;
  readonly author: string;
  readonly username: string;
  readonly color?: string;
  readonly replyTo?: string;
  readonly text: string;
  readonly badges: readonly { readonly label: string; readonly image?: string }[];
  readonly fragments: readonly {
    readonly text: string;
    readonly image?: string;
    readonly provider?: "7tv" | "bttv" | "ffz";
    readonly suffix?: string;
    readonly size?: "gigantified";
  }[];
};
type PlaybackFailure = "blocked" | "unavailable" | "interrupted" | "timeout";
export type PlaybackReceipt =
  | { readonly playbackId: string; readonly status: "ready" | "started" | "ended" }
  | { readonly playbackId: string; readonly status: "presented"; readonly capture: string }
  | { readonly playbackId: string; readonly status: "error"; readonly reason: PlaybackFailure };
export type ComponentPlayback = {
  readonly playbackId: string;
  readonly queueId: string;
  readonly itemId: string;
  readonly index: number;
  readonly title: string;
  readonly status: "loading" | "ready" | "started" | "presented" | "ended" | "error";
  readonly reason?: PlaybackFailure;
  /** A fresh host challenge. Echo its ID after the current data has painted. */
  readonly capture?: { readonly id: string; readonly digest: string };
};
/** Published slots change only upon explicit publication of the design. */
export type ComponentMedia = {
  readonly kind: "text" | "image" | "video" | "audio" | "font";
  readonly asset?: string;
  readonly mime?: string;
  readonly title: string;
  readonly fit: "cover" | "contain";
  readonly zoom: number;
  readonly volume: number;
  readonly loop: boolean;
};
export type ComponentState<
  Inputs = Readonly<Record<string, unknown>>,
  Properties = ComponentProperties,
  Library = Readonly<Record<string, ComponentMedia>>,
> = {
  readonly properties: Readonly<Properties>;
  readonly playback?: ComponentPlayback;
  readonly library?: Library;
} & (
  | { readonly status: "ready"; readonly data: Inputs }
  | { readonly status: "waiting" | "error"; readonly message: string }
);
export interface ComponentBridge<
  Inputs = Readonly<Record<string, unknown>>,
  Properties = ComponentProperties,
> {
  readonly properties: Readonly<Properties>;
  /** Current local preference for this component's layer, or null for its default. */
  readonly choice: string | null;
  /** Accept one 1–32 character [a-z0-9-] slug, or clear it with null. A local result only. */
  rememberChoice(value: string | null): boolean;
  /** Resolves a managed image in this app's authorized media scope. */
  image(handle: string): string;
  /** Offers an observation for the current authorized live frame. True means queued locally. */
  playback(receipt: PlaybackReceipt): boolean;
  subscribe(listener: (state: ComponentState<Inputs, Properties>) => void): () => void;
}
type Components<P> = P extends { components: infer C } ? C : never;
type Sources<P> = P extends { sources: infer S } ? S : never;
type Settings<P> = P extends { settings: infer S } ? SettingValues<S> : {};
type OverlayId<P> = P extends { components: infer C }
  ? {
      [K in keyof C & string]: C[K] extends { entry: string } ? K : never;
    }[keyof C & string]
  : never;
type Properties<C> = C extends { properties: readonly (infer F extends { key: string })[] }
  ? {
      readonly [Field in F as Field["key"]]: Field extends { default: unknown }
        ? SettingValue<Field>
        : SettingValue<Field> | undefined;
    }
  : {};
type Library<C> = C extends {
  library: readonly (infer Slot extends {
    id: string;
    accept: readonly ComponentMedia["kind"][];
  })[];
}
  ? {
      readonly [S in Slot as S["id"]]: ComponentMedia & {
        readonly kind: S["accept"][number] | "text";
        readonly asset?: SlotAssetName<S>;
      };
    }
  : never;

/** Latest connected sources are empty until the first observation. */
type LatestChat = Readonly<Partial<{ id: string; author: string; name: string; text: string }>>;
type Alert = {
  id: string;
  type: string;
  name: string;
  message: string;
  amount: number | null;
  currency: string | null;
};
type DisplayValue = string | number | boolean | null;
type SourceValue<P, S> = S extends { kind: "connected"; topic: "chat" }
  ? S extends { window: number }
    ? ChatWindow
    : LatestChat
  : S extends { kind: "connected"; topic: "metrics"; provider: infer Provider }
    ? {
        readonly provider: Provider;
        readonly values: Readonly<Record<string, DisplayValue | undefined>>;
      }
    : S extends { kind: "connected"; topic: "alerts" }
      ? Readonly<Partial<Alert & { detail: string }>>
      : S extends { kind: "settings"; keys: readonly (infer Key extends string)[] }
        ? Readonly<Partial<Pick<Settings<P>, Key & keyof Settings<P>>>>
        : S extends { kind: "webhook"; provider: "generic" }
          ? Readonly<Partial<{ id: string; type: string; receivedAt: number; payload: unknown }>>
          : S extends { kind: "webhook" }
            ? Readonly<
                Partial<Alert & { fields: Readonly<Record<string, DisplayValue | undefined>> }>
              >
            : unknown;
type Inputs<P, C> = C extends { inputs: infer Bindings }
  ? {
      readonly [K in keyof Bindings]: Bindings[K] extends keyof Sources<P>
        ? SourceValue<P, Sources<P>[Bindings[K]]>
        : unknown;
    }
  : {};

/** The ready variant exposes the aliases declared for this component. Validate arbitrary external data at the point of use. */
export type OverlayState<P, Id extends OverlayId<P>> = ComponentState<
  Inputs<P, Components<P>[Id]>,
  Properties<Components<P>[Id]>,
  Library<Components<P>[Id]>
>;
/** The frame exposes only assets requested by this overlay. */
export type OverlayContext<P, Id extends OverlayId<P>> = Pick<
  ComponentBridge,
  "choice" | "rememberChoice" | "image" | "playback"
> & {
  readonly properties: Properties<Components<P>[Id]>;
  asset(name: ComponentAssetName<P, Id>): string;
};

/** Subscribe inside a Stream3 overlay and return its unsubscribe function.
 * Use an import type for the plugin declaration to keep authoring code out of the frame. */
export function bindOverlay<P, Id extends OverlayId<P>>(
  id: Id,
  render: (state: OverlayState<P, Id>, bridge: OverlayContext<P, Id>) => void,
): () => void {
  const frame = globalThis as typeof globalThis & {
    readonly window?: { readonly stream3?: ComponentBridge };
    readonly stream3Assets?: Readonly<Record<string, string>>;
  };
  const host = frame.window?.stream3;
  if (!host) throw new Error("Open overlay " + id + " in a Stream3 preview or published frame.");
  const bridge: OverlayContext<P, Id> = {
    get properties() {
      return host.properties as Properties<Components<P>[Id]>;
    },
    get choice() {
      return host.choice;
    },
    rememberChoice: (value) => host.rememberChoice(value),
    image: (handle) => host.image(handle),
    playback: (receipt) => host.playback(receipt),
    asset(name) {
      const assets = frame.stream3Assets;
      if (!assets || !Object.hasOwn(assets, name))
        throw new Error("Missing asset " + name + " on " + id);
      return assets[name]!;
    },
  };
  return host.subscribe((state) => render(state as OverlayState<P, Id>, bridge));
}

/** Apply to a fresh name span. Animated layers are omitted when reduced motion is requested. */
export function chatNameStyle(
  line: Pick<ChatLine, "color" | "namePaint">,
  options: { reducedMotion?: boolean } = {},
) {
  const fallback = /^#[\da-f]{6}$/i.test(line.color ?? "") ? line.color! : "currentColor";
  const paint = line.namePaint;
  if (!paint) return { color: fallback };
  const layers: string[] = [];
  const reduced =
    options.reducedMotion ?? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  for (const layer of paint.layers) {
    if (!layer.opacity) continue;
    const tint = (value: string) =>
      /^#[0-9a-f]{8}$/i.test(value)
        ? value.slice(0, 7) +
          Math.round(Number.parseInt(value.slice(-2), 16) * layer.opacity)
            .toString(16)
            .padStart(2, "0")
        : fallback;
    if (layer.kind === "image") {
      if (reduced && layer.animated) continue;
      if (!/^\/chat-assets\/[a-f0-9]{64}$/.test(layer.image)) continue;
      const url = 'url("' + layer.image + '")';
      const faded = `-webkit-cross-fade(linear-gradient(transparent,transparent),${url},${layer.opacity})`;
      layers.push(
        layer.opacity < 1 && globalThis.CSS?.supports("background-image", faded) ? faded : url,
      );
    } else if (layer.kind === "color") {
      const value = tint(layer.color);
      layers.push("linear-gradient(" + value + "," + value + ")");
    } else {
      const fill =
        layer.kind === "linear"
          ? "linear-gradient(" + Number(layer.angle) + "deg"
          : "radial-gradient(" + (layer.shape === "circle" ? "circle" : "ellipse");
      const stops = layer.stops
        .map((stop) => tint(stop.color) + " " + Number(stop.at) * 100 + "%")
        .join(",");
      layers.push((layer.repeating ? "repeating-" : "") + fill + "," + stops + ")");
    }
  }
  if (!layers.length) return { color: fallback };
  const textShadow = paint.shadows
    .filter((s) => /^#[0-9a-f]{8}$/i.test(s.color))
    .map((s) => s.offsetX + "px " + s.offsetY + "px " + s.blur + "px " + s.color)
    .join(",");
  return {
    // 7TV paints the last layer on top. CSS backgrounds paint the first one on top.
    backgroundImage: layers.reverse().join(","),
    backgroundSize: "100% 100%",
    backgroundClip: "text",
    backgroundColor: fallback === "currentColor" ? "#ffffff" : fallback,
    color: "transparent",
    textShadow,
  };
}
