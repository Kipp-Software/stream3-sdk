// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
export type PagePosition =
  | { kind: "cursor"; cursor?: string }
  | { kind: "offset"; offset: number; limit: number }
  | { kind: "single" };
export type ProviderPage<T> = { items: readonly T[]; next?: string };
export type SyncWindow = { pages: number; rows: number; resume: PagePosition | null };

/** Persist each accepted page and its continuation together. A non-null resume means
 * that the page budget was reached. Never infer removal from a partial window. */
export function syncPages<T>(
  start: PagePosition,
  budget: number,
  read: (position: PagePosition) => Promise<ProviderPage<T>>,
  accept: (items: readonly T[], resume: PagePosition | null) => Promise<void>,
): Promise<SyncWindow> {
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > 100)
    throw Error("Choose 1–100 pages");
  return (async () => {
    const seen = new Set<string>();
    let resume: PagePosition | null = start;
    let pages = 0,
      rows = 0;
    while (resume && pages < budget) {
      const position: PagePosition = resume;
      if (position.kind === "cursor" && position.cursor !== undefined) {
        if (!position.cursor || position.cursor.length > 1024 || seen.has(position.cursor))
          throw Error("Invalid or repeated provider cursor");
        seen.add(position.cursor);
      }
      if (
        position.kind === "offset" &&
        (!Number.isSafeInteger(position.limit) ||
          position.limit < 1 ||
          position.limit > 100 ||
          !Number.isSafeInteger(position.offset) ||
          position.offset < 0)
      )
        throw Error("Choose an offset and 1–100 items");
      const { items, next } = await read({ ...position });
      if (
        !Array.isArray(items) ||
        items.length > (position.kind === "offset" ? position.limit : 100)
      )
        throw Error("Provider page exceeds the selected row budget");
      if (
        next !== undefined &&
        (position.kind !== "cursor" ||
          typeof next !== "string" ||
          !next ||
          next.length > 1024 ||
          seen.has(next))
      )
        throw Error("Invalid or repeated provider cursor");
      switch (position.kind) {
        case "single":
          resume = null;
          break;
        case "cursor":
          resume = next === undefined ? null : { kind: "cursor", cursor: next };
          break;
        case "offset": {
          const offset: number = position.offset + items.length;
          if (!Number.isSafeInteger(offset)) throw Error("Provider offset exhausted");
          resume = items.length === position.limit ? { ...position, offset } : null;
          break;
        }
      }
      await accept(items, resume && { ...resume });
      pages++;
      rows += items.length;
    }
    return { pages, rows, resume };
  })();
}

/** Caller supplies a stable, scoped ID and revision. Partial imports never imply deletion. */
export function catalogChanges<T>(
  prior: readonly T[],
  current: readonly T[],
  identity: (item: T) => string,
  revision: (item: T) => string,
  complete: boolean,
) {
  const index = (items: readonly T[]) => {
    if (items.length > 10000) throw Error("Compare at most 10000 projected rows at a time");
    const map = new Map<string, T>();
    for (const item of items) {
      const id = identity(item);
      if (!id || id.length > 256 || map.has(id))
        throw Error("Missing or duplicate catalog identity");
      map.set(id, item);
    }
    return map;
  };
  const previous = index(prior),
    next = index(current);
  const added: T[] = [],
    changed: T[] = [],
    removed: T[] = [];
  for (const [id, item] of next) {
    if (!previous.has(id)) added.push(item);
    else if (revision(previous.get(id)!) !== revision(item)) changed.push(item);
  }
  if (complete) for (const [id, item] of previous) if (!next.has(id)) removed.push(item);
  return { added, changed, removed };
}

export type Receipt = { channel: string; message: string; published: string; pending: boolean };
export type Publication =
  | { kind: "skip" | "review" }
  | { kind: "create" | "edit"; intent: Receipt };

/** Use a serialized queue per logical post. Save the pending intent before sending.
 * A matching receipt suppresses duplicates. An unresolved intent requires owner review. */
export function planPublication(
  prior: Receipt | undefined,
  channel: string,
  content: string,
): Publication {
  if (!channel || channel.length > 256 || !content || content.length > 16384)
    throw Error("Use a bounded destination and publication key");
  if (prior && (prior.pending || prior.channel !== channel)) return { kind: "review" };
  if (prior?.published === content) return { kind: "skip" };
  const message = prior?.message ?? "";
  return {
    kind: message ? "edit" : "create",
    intent: { channel, message, published: content, pending: true },
  };
}

export function confirmPublication(intent: Receipt, message: string): Receipt {
  if (
    !intent.pending ||
    !message ||
    message.length > 256 ||
    (intent.message && intent.message !== message)
  )
    throw Error("Check the destination and message before retrying");
  return { ...intent, pending: false, message };
}
