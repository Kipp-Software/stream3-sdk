# Audience, points and viewer values

Enable tracking per account in **Automations → Audience**. Grant operations and run access. Keep platform, broadcaster and viewer IDs together. Spending never changes observed watch time.

## Read history and balances

Use a [connected client](../README.md#connect-and-list-actions) with `core.audience-stats`, `core.audience-history` and `core.currency-get`.

```js
const viewer = { platform: "twitch", accountId: "1001", userId: "2001" };
const stats = await client.audience.get(viewer);
const page = await client.audience.history({ ...viewer, limit: 5 });
const wallet = { ...viewer, appId: "tutorial.watch-party", currency: "loyalty" };
const { balance } = await client.currencies.get(wallet);
```

Page with `nextCursor` for the same viewer until null. For `core.currency-spend` reuse the transaction ID on retry and verify completion before reporting redemption.

## Review one page of points

Pin `core.audience-query` to account, platform and source. Pin each `points.*` grant to definition and platform. Use `points.preview-bulk` then `points.update-bulk` for ≤40 distinct viewers.

```js
const channel = { platform: "twitch", accountId: "1001" };
const query = {
  ...channel,
  source: "stream",
  streamId,
  minimumMinutes: 5,
  minimumMessages: 1,
  since: 0,
};
const award = {
  definition: "Stars",
  platform: channel.platform,
  amount: "5",
  useMultipliers: false,
};

for await (const page of client.audience.pages(query)) {
  if (!page.userIds.length) continue;
  const input = { ...award, userIds: page.userIds, transactionId: crypto.randomUUID() };
  const { review, commit } = await client.points.prepare(input);
  if (!(await approve(review.changes))) break;
  await save(input, review.preview);
  await commit();
  break;
}
```

Supply `streamId`, approval and durable storage. Recover with `client.points.commit({ ...input, preview })`. Never reselect on retry. Preview again on conflict.

## Award an entire audience

For all matches use one snapshot instead of the per-page loop above.

```js
for await (const page of client.audience.pages(query)) {
  const review = await client.points.awardAudience({
    ...award,
    ...channel,
    snapshot: page.snapshot,
    jobId: "attendance-" + streamId,
    mode: "review",
  });
  if (await approve(review.total, review.plannedPoints)) await client.points.commitPayout(review);
  break;
}
```

Pin account and mode on `points.award-audience`. Grant `points.payout-job`, `points.commit-payout` and other follow-ups separately. Live freezes all matches and resumes after restart. Use `awardCutoff` for stored balances. Automatic `mode: "run"` needs explicit access.

Recover lost replies with `payoutJob({ definition, platform, jobId })`. Relaunch only with identical snapshot. On conflict inspect applied credits and approve a fresh `reviewRemaining(job)`. `cancelPayout(job)` preserves completed pages.

For plugin currency use `payoutRules` and `setPayoutState` scoped to app, currency, platform and account. Pin writable rule and pass the read revision.

## Resolve viewers

Grant `platform.viewer-resolve` on the connected provider and account. Keep the single verified ID from `client.accounts.resolveViewer({ provider: "youtube", accountId, lookup: "handle", value: handle })`. On JoystickTV require `has_viewer_id` and use the authenticated channel ID. Never trust usernames.

## Read and update viewer values

Use `ViewerQuery` and `ViewerPlan` from `@stream3/sdk`. Pin `core.viewer-query` and `core.viewer-batch` to platform, account, population and key, plus collection and mode for writes. Selected populations accept ≤100 IDs. Check `exists` and `omitted`. Only saved keys support change cursors.

```js
const batch = client.viewers.batch({
  ...channel,
  key: "score",
  population: "all-saved",
  collection: "season",
  jobId,
  mode: "increment",
  amount: 5,
  createMissing: false,
});
const preview = recovering ? await batch.status() : await batch.start();
if (
  !preview.managed &&
  preview.status === "running" &&
  (await approve(preview.total, preview.capacity))
) {
  await batch.commit(preview);
}
```

Freeze ≤50,000 targets. Erasure requires `*` and one pinned ID. Managed jobs outlive callers. Temporary jobs expire on restart. Capacity overflow rolls back the page and edits stay intact. Manual `advance` commits ≤32 targets. Recover using identical plan and ID. Review failures before resuming and conflicts before discarding. Never reuse discarded IDs.
