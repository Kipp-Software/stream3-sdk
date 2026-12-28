// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
export {
  definePlugin,
  result,
  type ActionCapabilities,
  workflow,
  type PluginDefinition,
  type ActionContext,
  type ActionOptions,
  type ActionArguments,
  type ArgumentValues,
  type ActionOutput,
  type ActionHandler,
  type Workflow,
} from "./actions.js";
export {
  earning,
  minutes,
  type CurrencyDefinition,
  type CurrencyAccess,
  type AudienceAccess,
} from "./loyalty.js";
export { setting, type Setting, type SettingValues } from "./settings.js";
export {
  event,
  externalEvent,
  customEvent,
  type NamedEventFields,
  type EventName,
  type TriggerContext,
  type ChatFields,
  type SharedContext,
  type ChatRole,
  type OwnerFields,
  type InputFields,
  type EventPayload,
  type PluginEventFields,
} from "./events.js";
export {
  twitch,
  youtube,
  kick,
  streamlabsDesktop,
  joystickTV,
  vTubeStudio,
  meldStudio,
  voicemod,
  speakerBot,
} from "./providers.js";
export type { Permission, OperationId, OperationGrant, VariableGrant } from "./permissions.js";
export type { GuestContext, GuestJson, ReadonlyGuestJson, GuestResult } from "./guest.js";
export type {
  OverlayContext,
  ComponentProperties as OverlayProperties,
  OverlayState,
} from "./browser.js";
export type { PluginEventTrigger } from "../generated/compiler.mjs";
