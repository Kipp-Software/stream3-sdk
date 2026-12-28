// SPDX-License-Identifier: AGPL-3.0-or-later
export { toActionContext, toGuestHandler } from "./action-test.js";
export { createPluginFixture } from "./simulation.js";
export { testPlugin, testCheckedPlugin, fixtureCoverage } from "./runner.js";
export type { PluginFixtures, FixtureCall } from "./samples.js";
export * from "./live.js";
export { triggerSamples, triggerInput, exactEvent } from "./trigger.js";
export { twitchChatFields } from "../generated/compiler.mjs";
export type { TwitchChatInput } from "@stream3/plugin/isolated-contract";
/** Plan a crash before acknowledging an entry, then redeliver from the checkpoint. */
export function interruptedReplay<T>(entries: readonly T[], interruptedIndex: number) {
  if (
    !Number.isSafeInteger(interruptedIndex) ||
    interruptedIndex < 0 ||
    interruptedIndex >= entries.length
  )
    throw Error("Select a delivery in this batch");
  return {
    before: entries.slice(0, interruptedIndex + 1),
    acknowledged: interruptedIndex,
    after: entries.slice(interruptedIndex),
  };
}
