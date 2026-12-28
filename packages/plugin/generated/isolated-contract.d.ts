// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
// Generated from stream3 by scripts/community/generate.ts. Do not edit.
// Type-only transport between the paired CLI and its private Studio/Live child.
type Value =
  | null
  | boolean
  | number
  | string
  | Value[]
  | { [key: string]: Value };
type Fields = Record<string, Value>;
export type LiveVariableAssertion = { scope: string; key: string } & (
  | { value: Value; absent?: never }
  | { absent: true; value?: never }
);
export type LiveCollectionAssertion = { collection: string; key: string } & (
  | { value: Value; revision?: number; absent?: never }
  | { absent: true; value?: never; revision?: never }
);
type Platform = "twitch" | "kick" | "youtube";
type Viewer = { platform: Platform; userId: string };
/** Text-only Twitch chat. The provider projector supplies derived words, aliases, badge roles and reply fields. */
export type TwitchChatInput = {
  accountId: string;
  messageId: string;
  userId: string;
  name: string;
  username?: string;
  text: string;
  color?: string;
  observedAt?: number;
  firstMessage?: boolean;
  badges?: readonly (
    | "broadcaster"
    | "moderator"
    | "vip"
    | "subscriber"
    | "founder"
  )[];
  reply?: {
    messageId: string;
    userId: string;
    username: string;
    name: string;
    text: string;
  };
};
export type LivePointsAssertion = Viewer & {
  definition: string;
  points: number;
};
export type LiveChatMessage = {
  userId: string;
  messageId: string;
  name: string;
  username?: string;
  text: string;
  role?: "broadcaster" | "moderator" | "subscriber" | "everyone";
  color?: string;
} & (
  | { platform: "twitch" | "kick"; channelId?: string }
  | {
      platform: "youtube";
      /** Live chat ID, distinct from the account and video. */
      channelId: string;
      /** Defaults to the selected broadcast. Supply another video ID for a monitored chat. */
      broadcastId?: string;
    }
);
export type LiveProviderState = {
  /** Replace retained messages for owner pickers without invoking their chat triggers. */
  messages?: LiveChatMessage[];
  /** Replace the synthetic Twitch account's channel reward catalog. */
  twitchRewards?: {
    id: string;
    title: string;
    cost: number;
    enabled?: boolean;
    paused?: boolean;
    manageable?: boolean;
  }[];
};
export type LiveDouble = {
  /** Exact resolved external step including destination and templated values. */
  step: Fields & { type: string };
  /** Simulate a provider refusal, or supply a synthetic provider result. */
} & ({ reject: true; result?: never } | { reject?: false; result?: Fields });
/** Only a Twitch roster contributes watch minutes. Other platforms use broadcast state alone. */
export type LivePresence = { streamId: string } & (
  | { platform: "twitch"; userIds: readonly string[]; ended?: never }
  | { platform: "kick" | "youtube"; userIds?: never; ended?: never }
  | { platform: Platform; ended: true; userIds?: never }
);
export type LiveOptions = {
  /** Enable native audience tracking for selected synthetic channels. */
  tracking?: Platform[];
  /** Simulate a fresh live broadcast for session-based first-message rules. */
  onAir?: boolean;
  /** Defaults to real time. Supply a fixed Unix timestamp in milliseconds for advance(). */
  now?: number;
  /** Synthetic IDs for community account pickers. No sign-in or provider access. */
  accounts?: { twitch?: string; youtube?: string; kick?: string };
  providers?: LiveProviderState;
  /** Synthetic local controls, with explicit grants to the listed package action keys. */
  streamDeckControls?: { id: string; actions: string[] }[];
  points?: {
    definition: string;
    initialBalance: number;
    balances?: (Viewer & { points: number })[];
  }[];
  quotes?: { text: string; author: string }[];
  /** Offline connection choices. Select them by ID in settings. */
  connections?: (
    | { provider: "obs"; id: string; scenes?: string[] }
    | { provider: "discord" | "audio"; id: string }
  )[];
  settings?: Record<string, string | number | boolean>;
  /** On first installation, deploy synthetic personal actions or timers for these setting keys. */
  targets?: string[];
  /** One passive listener per exact custom event name, deployed before activation. */
  observeEvents?: string[];
  /** Initial public values in this disposable profile before any action is enabled. */
  variables?: { scope: string; key: string; value: Value }[];
  /** Up to 64 entries for declared collections. Each collection starts at revision 1. */
  collections?: { collection: string; key: string; value: Value }[];
  /** Initial local group memberships. Identities remain scoped to each platform. */
  groups?: {
    name: string;
    members: { platform: "twitch" | "youtube" | "kick"; userId: string }[];
  }[];
  /** Synthetic values are created inside the child. Never pass credentials. */
  secretKeys?: string[];
  /** Defaults to every installed action. */
  actions?: string[];
  /** Defaults to the first ZIP's permissions. Updates require explicit approval of additions. */
  approvedPermissions?: string[];
};
export type LiveInput =
  | {
      /** Retain one authenticated message and route its normalized chat command. */
      chat: LiveChatMessage;
    }
  | {
      /** Exercise a packaged owner control using Live validation and its revision. */
      control: string;
      confirmed?: boolean;
      fields?: Record<string, string | number | boolean>;
      requestId?: string;
    }
  | ({
      /** A catalog ID such as chat:twitch:any or twitch:stream_online. */
      event: string;
      requestId?: string;
      userId?: string;
    } & (
      | { mode: "exact"; fields: Fields }
      | { mode?: "sample"; fields?: Fields }
    ))
  | {
      /** An action key from the manifest with a manual trigger. */
      action: string;
      arguments?: Fields;
      fields?: Record<string, string | number | boolean>;
      requestId?: string;
    };
export type LiveAdmission = {
  matched: number;
  duplicate: boolean;
  runs: string[];
};
export type LiveTrace = {
  id: string;
  action: string;
  status:
    | "running"
    | "queued"
    | "waiting"
    | "completed"
    | "cancelled"
    | "failed"
    | "interrupted";
  reason?:
    | "command-prefix"
    | "unexpected-call"
    | "provider-rejected"
    | "execution";
  steps: {
    index: number;
    type: string;
    status: string;
    calls: { method: string; status: string }[];
  }[];
};
export type LiveScenario = LiveOptions & {
  cases: {
    input: LiveInput;
    presence?: LivePresence;
    /** Reopen the profile before this case. Ephemeral provider state is cleared. */
    restart?: boolean;
    providers?: LiveProviderState;
    settings?: NonNullable<LiveOptions["settings"]>;
    advance?: number;
    doubles?: LiveDouble[];
    expect: {
      action?: string;
      steps?: string[];
      outputs?: Record<string, Fields>;
      variables?: LiveVariableAssertion[];
      collections?: LiveCollectionAssertion[];
      points?: LivePointsAssertion[];
    } & (
      | { status: "completed" | "cancelled" | "interrupted"; reason?: never }
      | { status: "failed"; reason?: LiveTrace["reason"] }
    );
  }[];
};
export type LiveInstall = {
  version: string;
  actions: Record<string, string>;
  permissions: string[];
};
export type LivePairing = {
  url: string;
  token: string;
  transport: "http" | "websocket";
  grantId: string;
};
export type LiveTranscript = {
  calls: { type: string; matched: boolean }[];
  remaining: number;
};
export type LiveCommand =
  | {
      type: "target";
      slot: string;
      expected:
        | { enabled: boolean }
        | { parentRunId: string; arguments: Fields };
    }
  | {
      type: "open";
      digest: string;
      now?: number;
      onAir?: boolean;
      accounts?: LiveOptions["accounts"];
      tracking?: LiveOptions["tracking"];
      connections?: LiveOptions["connections"];
    }
  | { type: "install"; archive: Uint8Array; options: LiveOptions }
  | { type: "advance"; milliseconds: number }
  | { type: "presence"; sample: LivePresence }
  | { type: "admit"; input: LiveInput }
  | { type: "inspect"; id: string; outputs?: Record<string, Fields> }
  | { type: "variables"; expected: LiveVariableAssertion[] }
  | { type: "providers"; state: LiveProviderState }
  | { type: "settings"; values: NonNullable<LiveOptions["settings"]> }
  | { type: "points"; expected: LivePointsAssertion[] }
  | { type: "collections"; expected: LiveCollectionAssertion[] }
  | { type: "expect"; doubles: LiveDouble[] }
  | { type: "transcript" }
  | { type: "pair" }
  | { type: "url" }
  | { type: "revoke"; grantId: string }
  | { type: "close" };
