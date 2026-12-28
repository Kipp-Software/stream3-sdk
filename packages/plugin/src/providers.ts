// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperOperationOutputs } from "../generated/guest.js";
import type { Allowed, GrantedParameters } from "./permissions.js";
import { event } from "./events.js";
export const providerName = (name: string) =>
  name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
type Name<S extends string> = S extends `${infer L}-${infer R}` ? `${L}${Capitalize<Name<R>>}` : S;
type Domain<K> = K extends `${infer P}.${string}` ? Name<P> : never;
type Method<K> = K extends `${string}.${infer M}` ? Name<M> : never;
type Keys<T> = T extends unknown ? keyof T : never;
type CheckedInput<A extends readonly unknown[], Expected> = A extends [infer Input, ...unknown[]]
  ? { 0: Record<Exclude<Keys<Input>, Keys<Expected>>, never> }
  : unknown;
export type Providers<P> = {
  readonly [D in Domain<Allowed<P>>]: {
    readonly [Id in Allowed<P> as Domain<Id> extends D ? Method<Id> : never]: <
      const A extends GrantedParameters<P, Id>,
    >(
      ...args: A & CheckedInput<NoInfer<A>, GrantedParameters<P, Id>[0]>
    ) => Promise<DeveloperOperationOutputs[Id]>;
  };
};
export const twitch = {
  emotes: {
    sevenTV: {
      added: event("twitch:stream3.twitch.7tv.emote.added"),
      removed: event("twitch:stream3.twitch.7tv.emote.removed"),
    },
    betterTTV: {
      added: event("twitch:stream3.twitch.bttv.emote.added"),
      removed: event("twitch:stream3.twitch.bttv.emote.removed"),
    },
  },
  follow: event("twitch:follow"),
  powerUp: event("twitch:power_up"),
  rewards: {
    created: event("twitch:channel.channel_points_custom_reward.add"),
    updated: event("twitch:channel.channel_points_custom_reward.update"),
    deleted: event("twitch:channel.channel_points_custom_reward.remove"),
    redemption: event("twitch:reward"),
  },
  chat: event("twitch:stream3.twitch.chat.message"),
  firstMessage: event("twitch:stream3.twitch.first_message"),
  online: event("twitch:stream_online"),
  offline: event("twitch:stream_offline"),
};
export const youtube = {
  chat: event("youtube:stream3.youtube.chat.message"),
  firstMessage: event("youtube:stream3.youtube.first_message"),
  messageDeleted: event("youtube:stream3.youtube.message_deleted"),
  online: event("youtube:stream3.youtube.broadcast_started"),
  broadcasts: {
    added: event("youtube:stream3.youtube.broadcast_added"),
    removed: event("youtube:stream3.youtube.broadcast_removed"),
    updated: event("youtube:stream3.youtube.broadcast_updated"),
    ended: event("youtube:stream3.youtube.broadcast_ended"),
  },
};
export const kick = {
  emotes: {
    sevenTV: {
      added: event("kick:stream3.kick.7tv.emote.added"),
      removed: event("kick:stream3.kick.7tv.emote.removed"),
    },
  },
  chat: event("kick:stream3.kick.chat.message"),
  firstMessage: event("kick:stream3.kick.first_message"),
  authenticated: event("kick:stream3.kick.account.authenticated"),
  chatConnected: event("kick:stream3.kick.chat.connected"),
  chatDisconnected: event("kick:stream3.kick.chat.disconnected"),
  online: event("kick:stream_online"),
};
export const streamlabsDesktop = {
  connected: event("streamlabs-desktop:streamlabs-desktop.connected"),
  disconnected: event("streamlabs-desktop:streamlabs-desktop.disconnected"),
  scene: event("streamlabs-desktop:scene"),
  streaming: event("streamlabs-desktop:streaming"),
  recording: event("streamlabs-desktop:recording"),
};
export const joystickTV = {
  connected: event("joysticktv:joysticktv.connected"),
  disconnected: event("joysticktv:joysticktv.disconnected"),
  chat: event("joysticktv:new_message"),
  tip: event("joysticktv:tipped"),
  resubscription: event("joysticktv:resubscribed"),
  giftedSubscriptions: event("joysticktv:gifted_subscriptions"),
  viewerCount: event("joysticktv:viewer_count_updated"),
  followerCount: event("joysticktv:follower_count_updated"),
  subscriberCount: event("joysticktv:subscriber_count_updated"),
  goalIncreased: event("joysticktv:tip_goal_increased"),
  goalMet: event("joysticktv:tip_goal_met"),
  milestone: event("joysticktv:milestone_completed"),
  subathonStarted: event("joysticktv:subathon_started"),
  subathonExtended: event("joysticktv:subathon_extended"),
  subathonEnded: event("joysticktv:subathon_ended"),
  tipItem: event("joysticktv:tip_menu_item_tipped"),
  follow: event("joysticktv:followed"),
  subscription: event("joysticktv:subscribed"),
  join: event("joysticktv:enter_stream"),
  leave: event("joysticktv:leave_stream"),
  spin: event("joysticktv:wheel_spin_claimed"),
  online: event("joysticktv:stream_started"),
  offline: event("joysticktv:stream_ending"),
};
export const vTubeStudio = {
  connected: event("vtube:vtube.connected"),
  disconnected: event("vtube:vtube.disconnected"),
  model: event("vtube:model"),
  configuration: event("vtube:configuration"),
  animation: event("vtube:animation"),
  item: event("vtube:item"),
  click: event("vtube:click"),
  hotkey: event("vtube:hotkey"),
  expression: event("vtube:expression"),
  background: event("vtube:background"),
  tracking: event("vtube:tracking"),
};
export const meldStudio = {
  connected: event("meld:meld.connected"),
  disconnected: event("meld:meld.disconnected"),
  scene: event("meld:scene"),
  effect: event("meld:effect"),
  monitor: event("meld:monitor"),
  visibility: event("meld:visibility"),
  mute: event("meld:mute"),
  recording: event("meld:recording"),
  streaming: event("meld:streaming"),
};
export const voicemod = {
  connected: event("voicemod:voicemod.connected"),
  disconnected: event("voicemod:voicemod.disconnected"),
  voice: event("voicemod:voice"),
  soundboard: event("voicemod:soundboard"),
  switch: event("voicemod:switch"),
};
export const speakerBot = {
  connected: event("speakerbot:speakerbot.connected"),
  disconnected: event("speakerbot:speakerbot.disconnected"),
};
