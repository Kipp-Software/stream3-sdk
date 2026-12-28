// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash, createPublicKey, verify } from "node:crypto";
import {
  parseCommunityFeed,
  decodeCommunityAppArchive,
  communityMigrationReview,
  type CommunityFeed,
  type CompiledCommunityApp,
} from "../generated/compiler.mjs";

type Release = CommunityFeed["releases"][number];
export interface PublisherArchive {
  bytes: Uint8Array;
  channel: Release["channel"];
  notes?: string;
}

/**
 * Build a static feed from the exact ZIPs a publisher has retained.
 * No uploads, writes or HTTP requests. The first entry is the release
 * against which upgrade and rollback compatibility are reported.
 */
export async function buildReleaseFeed(
  archives: readonly PublisherArchive[],
  options: { sign?: (payload: Uint8Array) => Uint8Array | Promise<Uint8Array> } = {},
) {
  if (!archives.length || archives.length > 32) throw new Error("Supply 1 to 32 release ZIPs.");
  let current: CompiledCommunityApp | undefined;
  const releases: Release[] = [];
  const reviews = [];
  for (const { bytes, channel, notes } of archives) {
    const copy = new Uint8Array(bytes);
    const app = await decodeCommunityAppArchive(copy);
    current ??= app;
    const feed = app.manifest.updates?.feed;
    const { id, version, author, publisherId } = app.manifest.metadata;
    if (
      !feed ||
      feed !== current.manifest.updates?.feed ||
      id !== current.manifest.metadata.id ||
      publisherId !== current.manifest.metadata.publisherId ||
      app.manifest.updates?.ed25519 !== current.manifest.updates?.ed25519 ||
      author !== current.manifest.metadata.author
    )
      throw new Error(
        "Every ZIP must declare the same publisher feed, signing key, publisher ID, author and plugin ID.",
      );
    const sha256 = createHash("sha256").update(copy).digest("hex");
    const helperSha256 = app.manifest.companion?.managed?.sha256;
    const key = app.manifest.updates?.ed25519;
    if (!!key !== !!options.sign)
      throw new Error("Supply a signing callback exactly when updates.ed25519 is declared.");
    let signature: string | undefined;
    if (key && options.sign) {
      const publicKey = createPublicKey({
        key: { kty: "OKP", crv: "Ed25519", x: key },
        format: "jwk",
      });
      const payload = Buffer.from(
        JSON.stringify([
          "stream3.release.v1",
          publisherId,
          id,
          version,
          channel,
          sha256,
          helperSha256 ?? null,
        ]),
      );
      const bytes = Buffer.from(await options.sign(Uint8Array.from(payload)));
      if (!verify(null, payload, publicKey, bytes))
        throw new Error("Release signature does not match updates.ed25519.");
      signature = bytes.toString("base64url");
    }
    releases.push({
      version,
      channel,
      sha256,
      ...(helperSha256 ? { helperSha256 } : {}),
      ...(signature ? { signature } : {}),
      ...(notes === undefined ? {} : { notes }),
    });
    reviews.push({
      filename: version + ".zip",
      helperChanged:
        JSON.stringify(app.manifest.companion?.managed) !==
        JSON.stringify(current.manifest.companion?.managed),
      fromCurrent: communityMigrationReview(current.manifest.settingsVersion ?? 1, app),
      toCurrent: communityMigrationReview(app.manifest.settingsVersion ?? 1, current),
    });
  }
  const json =
    JSON.stringify(
      {
        appId: current!.manifest.metadata.id,
        publisherId: current!.manifest.metadata.publisherId,
        releases,
      },
      null,
      2,
    ) + "\n";
  return { feed: parseCommunityFeed(json), json, url: current!.manifest.updates!.feed, reviews };
}
