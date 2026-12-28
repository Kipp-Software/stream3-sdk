// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { DeveloperOperationOutputs, DeveloperOperationInputs } from "../generated/guest.js";
import type { CommunityAppManifest } from "../generated/compiler.mjs";
import type { ImmutableGuestValue, ReadonlyGuestJson } from "./guest.js";
export { indexedCollection, publishedView, actionObservation } from "./data.js";
type Model = NonNullable<NonNullable<CommunityAppManifest["resources"]>["models"]>[number];
type Scalar = { string: string; number: number; boolean: boolean };
type Row<F extends Model["fields"][number]> = {
  readonly [K in F as K["required"] extends true ? K["name"] : never]: Scalar[K["type"]];
} & { readonly [K in F as K["required"] extends true ? never : K["name"]]?: Scalar[K["type"]] };
type Index<F extends Model["fields"][number]> = F extends { indexed: true } | { unique: true }
  ? { index: F["name"]; equal?: Scalar[F["type"]] } & (F["type"] extends "number"
      ? { minimum?: number; maximum?: number }
      : { minimum?: never; maximum?: never })
  : never;
export type Models<P> = P extends { resources: { models: readonly (infer M extends Model)[] } }
  ? M
  : never;
export type RecordOf<M extends Model> = Row<M["fields"][number]>;
export type StoredRecord<T> = {
  readonly value: T;
  readonly revision: number;
  readonly key: string;
};

export type CollectionName<P> =
  | Models<P>["collection"]
  | (P extends { resources: { collections: readonly (infer C extends string)[] } } ? C : never);
type Data<M> = [M] extends [never] ? ReadonlyGuestJson : M extends Model ? RecordOf<M> : never;
type Lookup<M> = [M] extends [never]
  ? { index: "$key"; equal?: string; minimum?: never; maximum?: never }
  : M extends Model
    ? | { index: "$key"; equal?: string; minimum?: never; maximum?: never }
      | Index<M["fields"][number]>
    : never;
type Operation = Extract<keyof DeveloperOperationInputs, `core.collection-${string}`>;
export type CollectionVerb = Operation extends `core.collection-${infer V}` ? V : never;
export type CollectionAccess<P> = Readonly<
  Partial<Record<CollectionName<P>, readonly Exclude<CollectionVerb, "transaction">[]>>
>;
type Grant<Id, V> = V extends CollectionVerb
  ? { id: `core.collection-${V}`; inputs: { collection: Id } }
  : never;
type Declared<C> = {
  [Id in keyof C]: C[Id] extends readonly (infer V)[] ? Grant<Id, V> : never;
}[keyof C];
type Matching<G, V extends CollectionVerb> = Extract<G, { id: `core.collection-${V}` }>;
type Limits<G, V extends CollectionVerb> =
  Matching<G, V> extends infer Rule
    ? Rule extends { inputs: infer I }
      ? Omit<I, "collection">
      : never
    : never;
type Page = { limit?: number; cursor?: string };
type ReadResult<K extends Operation, T> = Omit<DeveloperOperationOutputs[K], "entries"> & {
  readonly entries: readonly StoredRecord<T>[];
};
type Change<T> = { readonly key: string; readonly expectedRevision: number } & (
  | { readonly type: "set"; readonly value: T }
  | { readonly type: "delete" }
);
type Batch<T> = ImmutableGuestValue<
  Omit<DeveloperOperationInputs["core.collection-batch"], "collection" | "rows">
> & {
  rows?: readonly { readonly key: string; readonly expectedRevision: number; readonly value: T }[];
};
type Transaction<T> = ImmutableGuestValue<
  Omit<DeveloperOperationInputs["core.collection-transaction"], "collection" | "changes">
> & { changes: readonly Change<T>[] };
type Write = Promise<DeveloperOperationOutputs["core.collection-mutate"]>;
type SingleChanges<T> = {
  readonly set: (key: string, value: T, expectedRevision: number) => Write;
  readonly remove: (key: string, expectedRevision: number) => Write;
};
type Mutation<G, T> = {
  readonly mutate: (
    changes: (Limits<G, "mutate"> & { changes: readonly Change<T>[] })["changes"],
  ) => Write;
} & ({} extends Limits<G, "mutate"> ? SingleChanges<T> : {});
type IfAllowed<G, V extends CollectionVerb, Methods> = [Matching<G, V>] extends [never]
  ? {}
  : Methods;
/** Every method is projected from one of this collection's scoped grants. */
export type Collection<M extends Model, G, T = Data<M>> = IfAllowed<
  G,
  "get",
  {
    readonly get: (
      key: (Limits<G, "get"> & { key: string })["key"],
    ) => Promise<StoredRecord<T> | null>;
  }
> &
  IfAllowed<
    G,
    "list",
    {
      readonly list: (
        ...args: {} extends Limits<G, "list">
          ? [options?: Page]
          : [options: Page & Limits<G, "list">]
      ) => Promise<ReadResult<"core.collection-list", T>>;
    }
  > &
  IfAllowed<
    G,
    "query",
    {
      readonly query: (
        options: Lookup<M> &
          Page & { order?: "asc" | "desc"; rankKey?: string } & Limits<G, "query">,
      ) => Promise<ReadResult<"core.collection-query", T>>;
    }
  > &
  IfAllowed<G, "mutate", Mutation<G, T>> &
  IfAllowed<
    G,
    "batch",
    {
      readonly batch: (
        options: Batch<T> & Limits<G, "batch">,
      ) => Promise<ReadResult<"core.collection-batch", T>>;
    }
  > &
  IfAllowed<
    G,
    "transaction",
    {
      readonly transaction: (
        options: Transaction<T> & Limits<G, "transaction">,
      ) => Promise<DeveloperOperationOutputs["core.collection-transaction"]>;
    }
  >;
type IdFor<G> = G extends { id: Operation; inputs: { collection: infer Name extends string } }
  ? Name
  : never;
export type Collections<P, Grants, Access = {}, G = Grants | Declared<Access>> = {
  readonly [Id in IdFor<G>]: Collection<
    Extract<Models<P>, { collection: Id }>,
    Extract<G, { inputs: { collection: Id } }>
  >;
};
