// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** All aliases packaged with a plugin, including assets used only by actions. */
export type AssetName<P> = P extends { assets: infer A } ? keyof A & string : never;
/** A slot exposes either its packaged initial asset or its own published replacement. */
export type SlotAssetName<S> = S extends { id: infer Id extends string }
  ? `@${Id}` | (S extends { initial: infer Initial extends string } ? Initial : never)
  : never;
type PackagedAssetName<P, Id extends string> = P extends {
  components: Record<Id, { assets: readonly (infer A extends string)[] }>;
}
  ? Extract<A, AssetName<P>>
  : never;
/** Only requested aliases and published library slots can cross into the component frame. */
export type ComponentAssetName<P, Id extends string> =
  | PackagedAssetName<P, Id>
  | (P extends { components: Record<Id, { library: readonly (infer Slot)[] }> }
      ? SlotAssetName<Slot>
      : never);
export {
  fit,
  amplitude,
  presentation,
  readyImages,
  type FileRevision,
  type PlaybackItem,
  type PlaybackPolicy,
} from "./media.js";
