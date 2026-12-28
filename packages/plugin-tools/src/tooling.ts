// SPDX-License-Identifier: AGPL-3.0-or-later
export {
  compileCommunityApp as compilePluginFiles,
  compileCommunityAppArchive as readPluginArchive,
  decodeCommunityAppArchive as decodePlugin,
  encodeCommunityAppArchive as createPluginArchive,
  communityPermissions as inspectPermissions,
  eventSample,
  type FixtureInput,
  type FixtureMatch,
  type Source as PluginSource,
} from "../generated/compiler.mjs";
export {
  checkPlugin,
  executionReview,
  checked as compilePlugin,
  buildPlugin,
  type Diagnostic,
} from "./check.js";
export { previewPlugin, capturePluginFrame } from "./preview.js";
export { buildReleaseFeed, type PublisherArchive } from "./publisher.js";
export { triggerSamples } from "./trigger.js";
export type {
  CommunityAppManifest as PluginManifest,
  CommunityActionSource as ActionDefinition,
  CompiledCommunityApp as CompiledPlugin,
} from "../generated/compiler.mjs";
