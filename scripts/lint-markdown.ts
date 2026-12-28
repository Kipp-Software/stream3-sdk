// SPDX-License-Identifier: Apache-2.0
import { globSync, readFileSync } from "node:fs";
import { bannedPunctuation } from "./oxlint-copy.ts";

const files = [
  "README.md",
  ...globSync("packages/*/{README,CHANGELOG}.md"),
  ...globSync("packages/*/docs/*.md").sort(),
  ...globSync("docs/**/*.{md,markdown}").sort(),
];
for (const file of files) {
  const lines = readFileSync(file, "utf8").split(/\r\n|\n|\r/u);
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(new RegExp(bannedPunctuation, "gu"))) {
      const code = match[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
      console.error(`${file}:${index + 1}:${match.index + 1}: Rephrase copy containing U+${code}.`);
      process.exitCode = 1;
    }
  }
}
