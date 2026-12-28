// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { CommunityAppManifest } from "../generated/compiler.mjs";
export type Setting = NonNullable<CommunityAppManifest["settings"]>[number];
type WithoutKey<T> = T extends Setting ? Omit<T, "key"> : never;
export type SettingDefinition = WithoutKey<Setting>;
export type Settings = readonly Setting[] | Readonly<Record<string, SettingDefinition>>;
export type SettingMap<S> = S extends readonly Setting[] ? { [F in S[number] as F["key"]]: F } : S;
export type SettingValue<F> = F extends { type: "number" }
  ? number
  : F extends { type: "boolean" }
    ? boolean
    : F extends
          | { type: "choice"; options: readonly { value: infer V extends string }[] }
          | { type: "asset"; aliases: readonly (infer V extends string)[] }
          | { type: "source"; sources: readonly (infer V extends string)[] }
      ? V
      : F extends { type: "repeat"; fields: infer Fields extends Settings }
        ? readonly SettingValues<Fields>[]
        : string;
// The action bridge always normalizes a repeat group to an array. Other
// settings can be missing until configured or when hidden by another field.
type PublishedValue<F> = F extends { type: "repeat" } | { default: string | number | boolean }
  ? SettingValue<F>
  : F extends { required: true }
    ? F extends { visibleWhen: unknown }
      ? SettingValue<F> | undefined
      : SettingValue<F>
    : SettingValue<F> | undefined;

export type SettingValues<S> = {
  readonly [
    K in keyof SettingMap<S> as SettingMap<S>[K] extends { type: "secret" | "observe" | "view" }
      ? never
      : K
  ]: PublishedValue<SettingMap<S>[K]>;
};
function field<T extends Setting["type"]>(type: T) {
  return <const O extends Omit<Extract<SettingDefinition, { type: T }>, "type">>(options: O) => ({
    ...options,
    type,
  });
}
export const setting = {
  text: field("text"),
  number: field("number"),
  boolean: field("boolean"),
  choice: field("choice"),
  account: field("account"),
  connection: field("connection"),
  secret: field("secret"),
  asset: field("asset"),
  color: field("color"),
  repeat: field("repeat"),
  action: field("action"),
  timer: field("timer"),
  observe: field("observe"),
  view: field("view"),
  scene: field("scene"),
  source: field("source"),
};
export { operatorPages, ownerTable, profileDraft } from "./panels.js";
