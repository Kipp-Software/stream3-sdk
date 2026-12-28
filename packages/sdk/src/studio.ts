// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { WaitOptions } from "./client.js";
import { operationSubmission, type TypedOperationSubmission } from "./operations.js";

export type StudioInventory =
  | "core.vtube-models"
  | "core.vtube-meshes"
  | "core.vtube-tags"
  | "core.meld-effects"
  | "core.meld-layer-tracks"
  | "core.voicemod-boards"
  | "core.voicemod-sounds"
  | "core.vtube-hotkeys"
  | "core.vtube-expressions"
  | "core.meld-scenes"
  | "core.meld-tracks"
  | "core.meld-layers"
  | "core.voicemod-voices";
type Execute = (
  submission: TypedOperationSubmission<StudioInventory>,
  options?: WaitOptions,
) => Promise<{ selectedId?: string }>;

/** Select exactly one item from the provider's full response in a single read. */
export function studioLookups(execute: Execute) {
  async function select(
    submission: TypedOperationSubmission<StudioInventory>,
    options?: WaitOptions,
  ) {
    const { selectedId } = await execute(submission, options);
    if (!selectedId) throw new Error(submission.operation + " did not return a unique ID");
    return selectedId;
  }
  const lookup = (exactName: string) => ({ page: 1, exactName });
  return {
    modelId: (name: string, options?: WaitOptions) =>
      select(operationSubmission("core.vtube-models", lookup(name)), options),
    meshName: (modelId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.vtube-meshes", { ...lookup(name), modelId }), options),
    meshTag: (modelId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.vtube-tags", { ...lookup(name), modelId }), options),
    hotkeyId: (modelId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.vtube-hotkeys", { ...lookup(name), modelId }), options),
    expressionFile: (modelId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.vtube-expressions", { ...lookup(name), modelId }), options),
    sceneId: (name: string, options?: WaitOptions) =>
      select(operationSubmission("core.meld-scenes", lookup(name)), options),
    layerId: (sceneId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.meld-layers", { ...lookup(name), sceneId }), options),
    layerTrackId: (sceneId: string, layerId: string, name: string, options?: WaitOptions) =>
      select(
        operationSubmission("core.meld-layer-tracks", { ...lookup(name), sceneId, layerId }),
        options,
      ),
    effectId: (sceneId: string, layerId: string, name: string, options?: WaitOptions) =>
      select(
        operationSubmission("core.meld-effects", { ...lookup(name), sceneId, layerId }),
        options,
      ),
    boardId: (name: string, options?: WaitOptions) =>
      select(operationSubmission("core.voicemod-boards", lookup(name)), options),
    soundId: (boardId: string, name: string, options?: WaitOptions) =>
      select(operationSubmission("core.voicemod-sounds", { ...lookup(name), boardId }), options),
    trackId: (name: string, options?: WaitOptions) =>
      select(operationSubmission("core.meld-tracks", lookup(name)), options),
    voiceId: (name: string, options?: WaitOptions) =>
      select(operationSubmission("core.voicemod-voices", lookup(name)), options),
  };
}
