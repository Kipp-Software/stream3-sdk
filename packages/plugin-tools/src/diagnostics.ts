// SPDX-License-Identifier: AGPL-3.0-or-later
import { SourceMap } from "node:module";
import { posix } from "node:path";

export const handlerFile = (action: string, step: number) =>
  "handlers/" + action + "-" + step + ".js";

/** QuickJS reports positions in its broker harness. Find the bundled script's
 * actual offset before following the composed esbuild map into the project. */
export function guestLocation(
  map: string | undefined,
  action: string,
  index: number,
  source: string,
  script: string,
  stack: unknown,
) {
  if (!map || typeof stack !== "string") return "";
  const offset = script.lastIndexOf(source);
  if (offset === -1) return "";
  const startLine = script.slice(0, offset).split("\n").length;
  const layout = new SourceMap(JSON.parse(map));
  const count = source.split("\n").length;
  for (const frame of stack.matchAll(/:(\d+):(\d+)\)?$/gm)) {
    const line = Number(frame[1]) - startLine;
    if (line < 0 || line >= count) continue;
    const hit = layout.findEntry(line, Number(frame[2]) - 1);
    if (!("originalSource" in hit)) continue;
    const path = posix.join(
      "dist/maps",
      posix.dirname(handlerFile(action, index)),
      hit.originalSource,
    );
    if (path.startsWith("src/"))
      return path + ":" + (hit.originalLine + 1) + ":" + (hit.originalColumn + 1) + " ";
  }
  return "";
}
