// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** A label is presentation only. Resolve kind and ID inside the current approved connection. */
export type IntegrationResource = {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
};
export type ResourceCursor = { readonly revision: string; readonly offset: number };
export type ResourceSnapshot<T extends IntegrationResource> = {
  readonly revision: string;
  readonly resources: readonly T[];
};
export type ResourcePage<T extends IntegrationResource> = ResourceSnapshot<T> & {
  readonly nextOffset: number | null;
};
export type ResourceWindow<T extends IntegrationResource> = ResourceSnapshot<T> & {
  readonly resume: ResourceCursor | null;
};
type Reader<T extends IntegrationResource> = (
  input: ResourceCursor | { offset?: never; revision?: never },
) => Promise<ResourcePage<T>>;

export function findResource<T extends IntegrationResource, K extends T["kind"]>(
  snapshot: ResourceSnapshot<T>,
  kind: K,
  id: string,
) {
  return snapshot.resources.find((r): r is T & { kind: K } => r.kind === kind && r.id === id);
}

/** Read up to the chosen number of pages in a single invocation. Save resume alongside the rows. */
export async function readResources<T extends IntegrationResource>(
  read: Reader<T>,
  options: { cursor?: ResourceCursor; pages?: number } = {},
): Promise<ResourceWindow<T>> {
  const budget = options.pages ?? 1;
  if (!Number.isInteger(budget) || budget < 1 || budget > 16)
    throw Error("Choose 1–16 pages per action");
  let cursor = options.cursor;
  if (cursor && (!cursor.revision || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0))
    throw Error("Invalid resource cursor");
  const resources: T[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < budget; i++) {
    const page = await read(cursor ?? {});
    if (!page.revision || (cursor && page.revision !== cursor.revision))
      throw Error("Resources changed. Start with a fresh snapshot.");
    for (const resource of page.resources) {
      const key = JSON.stringify([resource.kind, resource.id]);
      if (ids.has(key) || resources.length >= 2000)
        throw Error("Ambiguous or oversized resource window");
      ids.add(key);
      resources.push(resource);
    }
    if (page.nextOffset === null) return { resources, revision: page.revision, resume: null };
    if (!page.resources.length || page.nextOffset !== (cursor?.offset ?? 0) + page.resources.length)
      throw Error("Invalid resource continuation");
    cursor = { offset: page.nextOffset, revision: page.revision };
  }
  return { resources, revision: cursor!.revision, resume: cursor! };
}

/** Uniform selection across a large catalog takes at most two reads, both at the same revision. */
export async function sampleResource<T extends IntegrationResource>(
  read: (input: Parameters<Reader<T>>[0]) => Promise<ResourcePage<T> & { total: number }>,
  random = Math.random(),
): Promise<T | undefined> {
  if (!(random >= 0 && random < 1)) throw Error("Choose a random fraction in [0, 1)");
  const first = await read({});
  if (first.total === 0) return;
  const index = Math.floor(first.total * random);
  if (index < first.resources.length) return first.resources[index];
  const page = await read({ offset: index, revision: first.revision });
  if (!page.resources.length || page.revision !== first.revision || page.total !== first.total)
    throw Error("Resources changed. Start with a fresh snapshot.");
  return page.resources[0];
}
