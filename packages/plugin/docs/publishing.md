# Share a release

Preserve plugin and local IDs. Bump the version, then [build and inspect](../README.md#check-test-and-distribute). Override the destination with `pnpm exec stream3 build . ./release.zip`. Keep original ZIPs and the notices in bundled scripts. Include `STREAM3-LICENSE.txt` with copied starter sources. Keep the compiler and isolated host out of plugin archives.

## Optional publisher feed

Pin `updates.feed` in every package to a public HTTPS `.json` URL without query, fragment, credentials or custom port. Build offline with the current ZIP first and ≤31 other distinct versions.

```js
import { buildReleaseFeed } from "@stream3/plugin-tools/tooling";
import { readFile, writeFile } from "node:fs/promises";

const { json, url, reviews } = await buildReleaseFeed([
  { bytes: await readFile("1.1.0.zip"), channel: "stable", notes: "New banner" },
  { bytes: await readFile("1.0.0.zip"), channel: "stable" },
]);
console.table(reviews);
console.log(url);
await writeFile("releases.json", json, { flag: "wx" });
```

1. Verify initial provenance independently. For signed feeds set `publisherId` and `updates.ed25519` (public JWK base64url `x`). Use `buildReleaseFeed(archives, { sign: payload => sign(null, payload, privateKey) })` with `node:crypto`. Keep private keys outside sources and releases.
2. Signatures cover identity, version, channel, archive and managed helper digests. Studio checks the installed key. Release notes are informational. Check `helperChanged` before replacing executables.
3. Review `fromCurrent` and `toCurrent` migrations relative to the first ZIP. Installation rechecks dependencies and values. Older code cannot restore data or downgrade settings schemas.
4. Host unchanged `VERSION.zip` files alongside the ≤64 KiB feed. Choose `stable` or `preview`. Studio checks on demand and verifies digest, identity and version before review. Checksums alone cannot establish publisher identity.
