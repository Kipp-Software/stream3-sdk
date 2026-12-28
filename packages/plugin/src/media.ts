// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Map media into a target rectangle without changing aspect ratio. */
export function fit(
  source: { width: number; height: number },
  target: { width: number; height: number },
  mode: "contain" | "cover",
) {
  if (
    ![source.width, source.height, target.width, target.height].every(
      (n) => Number.isFinite(n) && n > 0,
    )
  )
    throw Error("Supply positive, finite media dimensions");
  const scale = (mode === "contain" ? Math.min : Math.max)(
    target.width / source.width,
    target.height / source.height,
  );
  const width = source.width * scale,
    height = source.height * scale;
  return { x: (target.width - width) / 2, y: (target.height - height) / 2, width, height };
}
export function amplitude(decibels: number) {
  if (!Number.isFinite(decibels) || decibels > 20) throw Error("Supply a finite gain up to 20 dB");
  return 10 ** (decibels / 20);
}

export type PlaybackPolicy = "fifo" | "priority" | "interrupt" | "replace" | "coalesce";
export type PlaybackItem = { id: string; title: string; priority?: number; group?: string };

/** Publish a complete bounded snapshot per independent, approved presentation channel. */
export function presentation(
  playbackId: string,
  policy: PlaybackPolicy,
  items: readonly PlaybackItem[],
) {
  const reference = (value: string) =>
    typeof value === "string" && value.length >= 1 && value.length <= 200;
  if (
    !reference(playbackId) ||
    !["fifo", "priority", "interrupt", "replace", "coalesce"].includes(policy)
  )
    throw Error("Choose a presentation ID and policy");
  if (items.length > 64)
    throw Error("Presentation queue full. Keep at most 64 entries per channel");
  const ids = new Set<string>();
  return {
    playbackId,
    policy,
    items: items.map(({ id, title, priority, group }) => {
      if (!reference(id) || !reference(title) || ids.has(id))
        throw Error("Provide unique item IDs and nonempty titles up to 200 characters");
      if (priority !== undefined && (!Number.isInteger(priority) || priority < 0 || priority > 255))
        throw Error("Use an integer priority from 0 to 255");
      if (group !== undefined && !reference(group))
        throw Error("Choose a coalescing group up to 200 characters");
      ids.add(id);
      return {
        id,
        title,
        ...(priority !== undefined ? { priority } : {}),
        ...(group !== undefined ? { group } : {}),
      };
    }),
  };
}

export type FileRevision = { name: string; bytes: number; ready: boolean; version: string };
/** Filter one inspected folder page. Persist delivery evidence separately by version. */
export function readyImages(page: { files?: readonly FileRevision[]; nextCursor: string | null }) {
  if (!page.files) throw Error("Request inspect on the approved folder listing");
  if (page.files.length > 20) throw Error("Check one folder page at a time");
  const images = page.files
    .filter(
      (file) =>
        file.ready &&
        /\.(png|jpe?g)$/iu.test(file.name) &&
        file.bytes > 0 &&
        file.bytes <= 12 * 1024 * 1024,
    )
    .map((file) => {
      if (!/^[a-f0-9]{64}$/u.test(file.version)) throw Error("Missing image revision");
      return { name: file.name, version: file.version };
    });
  return { images, cursor: page.nextCursor ?? "" };
}
