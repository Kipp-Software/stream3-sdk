// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { CommunityAppManifest } from "../generated/compiler.mjs";
import type { OperationInputs, OperationOutputs, ImmutableGuestValue } from "./guest.js";
import type { SettingMap } from "./settings.js";

export type ManifestCurrency = NonNullable<
  NonNullable<CommunityAppManifest["resources"]>["currencies"]
>[number];
type Policy = ManifestCurrency["earn"][number];
type Rule<K extends Policy["type"]> = Extract<Policy, { type: K }>;
type Watch = Rule<"watch-time">;
type Chat = Rule<"chat">;
/** Only the Twitch roster supplies minute observations. Chat credits start with activation. */
export type CurrencyDefinition = Omit<ManifestCurrency, "enrollment" | "earn"> &
  (
    | { readonly enrollment: "from-activation"; readonly earn: readonly [Chat] }
    | {
        readonly platform: "twitch";
        readonly enrollment: ManifestCurrency["enrollment"];
        readonly earn: readonly [Watch] | readonly [Watch, Chat] | readonly [Chat, Watch];
      }
  );
type Exact<T, Shape> = T & Record<Exclude<keyof T, keyof Shape>, never>;

/** Whole minutes between eligible observations or chat credits. */
export function minutes<const N extends number>(value: N): N {
  if (!Number.isSafeInteger(value) || value < 1)
    throw Error("Choose a positive whole number of minutes");
  return value;
}

type WatchOptions = { every: Watch["minutes"]; points: Watch["points"] };
type ChatOptions = {
  cooldown: Chat["cooldownMinutes"];
  points: Chat["points"];
  liveOnly?: boolean;
  excludeCommands?: boolean;
};
function fields(value: object, allowed: readonly string[]) {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) throw Error("Unknown earning option " + key);
}
export const earning = {
  /** Earn from the host's observed minutes. Spending never modifies audience history. */
  watchTime<const T extends WatchOptions>(options: Exact<T, WatchOptions>): Watch {
    fields(options, ["every", "points"]);
    return { type: "watch-time", minutes: minutes(options.every), points: options.points };
  },
  /** The first eligible message starts a rolling cooldown. Ignored messages never extend it. */
  chat<const T extends ChatOptions>(options: Exact<T, ChatOptions>): Chat {
    fields(options, ["cooldown", "points", "liveOnly", "excludeCommands"]);
    return {
      type: "chat",
      cooldownMinutes: minutes(options.cooldown),
      points: options.points,
      liveOnly: options.liveOnly ?? true,
      excludeCommands: options.excludeCommands ?? true,
    };
  },
};

type AccountKey<Settings, Platform> = {
  [K in keyof SettingMap<Settings>]: SettingMap<Settings>[K] extends {
    type: "account";
    required: true;
    provider: Platform;
  }
    ? K
    : never;
}[keyof SettingMap<Settings>] &
  string;
type Currency<P> = P extends {
  resources: { currencies: readonly (infer C extends CurrencyDefinition)[] };
}
  ? C
  : never;
type Account<P, Platform> = P extends { settings: infer S } ? AccountKey<S, Platform> : never;
type AccountBinding<P, C> = C extends CurrencyDefinition
  ? C["accountSetting"] extends Account<P, C["platform"]>
    ? never
    : C["id"]
  : never;
export type ValidCurrencyAccounts<P> = [AccountBinding<P, Currency<P>>] extends [never]
  ? unknown
  : { resources: "Bind each currency to a required account setting of the matching platform" };

export const currencyOperations = {
  get: "core.currency-get",
  spend: "core.currency-spend",
  rules: "points.payout-rules",
  setChat: "points.payout-state",
  setWatchTime: "points.payout-state",
} as const;
export const audienceOperations = {
  get: "core.audience-stats",
  history: "core.audience-history",
  eligible: "core.audience-query",
} as const;
export const payoutRule = { setChat: "chat", setWatchTime: "watch-time" } as const;
export type CurrencyVerb = keyof typeof currencyOperations;
export type AudienceVerb = keyof typeof audienceOperations;
type Access<V extends string> = readonly [V, ...V[]];
export type CurrencyAccess<P> = Partial<
  Record<P extends undefined ? string : Currency<P>["id"], Access<CurrencyVerb>>
>;
export type AudienceAccess<P> = {
  accountSetting: P extends undefined ? string : Account<P, CurrencyDefinition["platform"]>;
  access: Access<AudienceVerb>;
};

type Spend = OperationInputs["core.currency-spend"];
type SpendRequest<C> = Pick<Spend, "userId" | "amount" | "transactionId"> &
  (C extends { deliveryKey: string }
    ? { delivery: NonNullable<Spend["delivery"]> }
    : { delivery?: never });
type RuleState = Pick<OperationInputs["points.payout-state"], "expectedRevision" | "enabled">;
type Rules = Promise<ImmutableGuestValue<OperationOutputs["points.payout-rules"]>>;
type Eligible = Extract<OperationInputs["core.audience-query"], { source: "stream" }>;
export type Eligibility = Omit<
  Eligible,
  "accountId" | "platform" | "source" | "limit" | "cursor" | "since"
> &
  Partial<Pick<Eligible, "limit" | "cursor" | "since">>;
type CurrencyMethods<C> = {
  rules(): Rules;
  setChat(state: RuleState): Rules;
  setWatchTime(state: RuleState): Rules;
  get(userId: string): Promise<OperationOutputs["core.currency-get"]>;
  spend(request: SpendRequest<C>): Promise<OperationOutputs["core.currency-spend"]>;
};
type AudienceMethods = {
  eligible(
    criteria: Eligibility,
  ): Promise<ImmutableGuestValue<OperationOutputs["core.audience-query"]>>;
  get(userId: string): Promise<ImmutableGuestValue<OperationOutputs["core.audience-stats"]>>;
  history(
    userId: string,
    page?: Pick<OperationInputs["core.audience-history"], "cursor" | "limit">,
  ): Promise<ImmutableGuestValue<OperationOutputs["core.audience-history"]>>;
};
export type Currencies<P, O> = O extends { currencies: infer G }
  ? {
      readonly [K in keyof G & Currency<P>["id"]]: Pick<
        CurrencyMethods<Extract<Currency<P>, { id: K }>>,
        G[K] extends readonly (infer V extends CurrencyVerb)[] ? V : never
      >;
    }
  : {};
export type Audience<O> = O extends {
  audience: { access: readonly (infer V extends AudienceVerb)[] };
}
  ? Pick<AudienceMethods, V>
  : {};

export type ValidAccess<P, O> = (O extends { currencies: infer G }
  ? { currencies: Exact<G, CurrencyAccess<P>> }
  : unknown) &
  (O extends { audience: infer G } ? { audience: Exact<G, AudienceAccess<undefined>> } : unknown) &
  (O extends { currencies: unknown } | { audience: unknown } ? { settings: true } : unknown);
