// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Fold only the command word. Preserve case in user content. */
export function command(text: string, prefix = "!") {
  const line = text.trim();
  if (!prefix || !line.startsWith(prefix)) return null;
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(line.slice(prefix.length));
  return match ? { name: match[1].normalize("NFC").toLowerCase(), args: match[2] ?? "" } : null;
}
export function chunks(text: string, limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4096 || text.length > 65536)
    throw Error("Use up to 65536 characters and a limit of 1 to 4096 code points");
  const points = Array.from(text),
    result: string[] = [];
  for (let i = 0; i < points.length; i += limit) result.push(points.slice(i, i + limit).join(""));
  return result;
}
