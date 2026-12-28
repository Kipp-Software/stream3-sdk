# Collections, viewers and points

## Limit access to collections

Use `resources.models` for typed rows or `resources.collections` for JSON. Grant `collections: { scores: ["list"] }` for `await ctx.collections.scores.list({ limit: 10 })`. Grant each method separately. `mutate` includes revision-checked `set` and `remove`. Scope `core.collection-transaction` to app, collection, namespace and points definition.

Type helpers with `ActionCapabilities<typeof plugin, typeof grants>` (constant grant tuple) or `SharedContext<A | B>` across events.

## Observe actions and read published data

- Add `{ type: "observe", key: "finished", label: "Refresh after", actionId: "refresh", outcome: "completed" }`. When the owner-selected deployment completes, use the manual handler’s `actionObservation(ctx.input)` only to trigger refresh. Ignore null.
- Publish a dedicated model with `publish: { name: "Activity", version: 1 }`. Approved readers see **every key and field**. In a separate ZIP declare a `view` setting for that collection and version. Pin `core.view-query` to reader app and slot.
- In workflows import `publishedView` from `@stream3/plugin/data`. Use `publishedView("example.reader", "recent", ctx.operations.invoke, decode).pages()` with row validation. Respect guest call budgets. Restart on stale revisions or replay gaps. Review replacement bindings.

## Limit access to viewer data and chat

Keep platform, account and stable viewer ID together. `ctx.providers.platform.viewerResolve({ provider: "kick", accountId: "123", lookup: "login", value: "alex" })` requires exactly one match. Grant `platform.viewer-resolve` and downstream calls separately.

Pin `core.viewer-query` to platform, account, key and population. For owner choices use `accountId: "$channel"` and `key: "$scorekey"` (1–60 lowercase letters, digits or underscores). Use `bindings: { channel: "123", scorekey: "points" }` in tests and resolved values in mocks. Unset optional accounts lose grants.

- `observed` selects saved holders on the roster. Values span accounts on a platform. Other channels’ names stay private. `all-` selects platform holders, `roster-` includes missing keys and `selected-` accepts 1–100 distinct IDs. Choose `saved` or `temporary`. Check `exists` and `omitted` before interpreting null.
- Page 1–20 rows from `cursor: ""` until `nextCursor` is null. For `top` or `bottom` repeat `excludeUserIds` (≤120) and `excludeLogins` (space/comma separated). `rankUserId` gives one-based snapshot rank, ties by viewer ID. Use `compareScore` across platforms with consistent tie breaking.
- Keep `changesCursor` for saved `order: "changes"`. Changes ignore exclusions. Refresh snapshots for temporary data, expiry and roster changes.
- `core.viewer-delete` requires count review, preview token and 1–20 distinct preview `{ userId, revision }` rows. Conflicts abort the batch. For atomic variable writes grant read/write by scope and prefix. Commit 1–64 distinct entries like `await ctx.variables.commit([{ scope: "viewer:twitch:123", key: "score", value: 10, revision: null }])`. Null creates, exact revisions replace. Check `applied` and zero-based conflicts.
- `core.user-in-group` with empty group checks any local group. Pin `core.delete-message` to platform, account and channel. Require a recent authenticated message or confirmed selection. Check uncertain results with the provider.

## Select and manage viewers

For a Twitch draw use `platform.random-users-get` with `mode: "live"`, `presentOnly: true` and `activeOnly: true`. Enable history and event scopes before going live. Connected chatters qualify through current-session chat, redemptions, subscriptions, gifts sent or cheers. Missing stream boundaries or index overflow stop the draw.

Import `viewerJob` and `viewerPages` from `@stream3/plugin/viewers`. Pin `core.viewer-batch` like a query plus declared collection and mode.

```ts
const target = {
  platform: "kick",
  accountId: "123",
  population: "all-saved",
  key: "score",
} as const;
const pages = viewerPages((cursor) =>
  ctx.operations.invoke("core.viewer-query", { ...target, order: "id", cursor, limit: 20 }),
);
const job = viewerJob({
  ...target,
  collection: "season",
  jobId: "week7",
  mode: "increment",
  amount: 5,
  createMissing: false,
});
const preview = await ctx.operations.invoke("core.viewer-batch", job.start());
```

Review `total` and key/byte `capacity` before `job.commit(preview)`. `erase-viewer` requires `*` and a grant pinned to one selected ID. `job.run()` skips review.

Live rechecks the action every page (≤32 of 50,000 targets), preserves edited targets and recovers saved jobs only. Recreate the same plan to query `job.status()`. Page conflicts from `job.status("")` via `nextConflict`. Cancel, resume or commit with current progress. Use `viewerProgress` for manual pages. Review before discarding completed or cancelled jobs.

## Earn and spend loyalty points

Enable **Automations → Audience → History & loyalty** per account. Plugins share observed presence and chat. Gaps earn nothing. Presence cannot prove viewing.

Use a required Twitch account setting `channel`. Import `earning` and `minutes` from `@stream3/plugin` for this `resources.currencies` entry.

```ts
const stars = {
  id: "stars",
  name: "Stars",
  platform: "twitch",
  accountSetting: "channel",
  enrollment: "from-activation",
  earn: [
    earning.watchTime({ every: minutes(1), points: 1 }),
    earning.chat({ cooldown: minutes(5), points: 1, liveOnly: true, excludeCommands: true }),
  ],
} as const;
```

Use each rule at most once. Chat filters default to true. Watch time requires Twitch `moderator:read:chatters`. `include-history` starts paused pending owner approval of prior minutes. Chat works on Twitch, YouTube and Kick. Extra messages never reset cooldown. `liveOnly` requires fresh broadcast evidence. Chat never backfills and chat-only currencies require `from-activation`.

- With `settings: true` grant `audience: { accountSetting: "channel", access: ["get", "history", "eligible"] }` independently of currency reads. Page `ctx.audience.history(userId, { limit: 3 })` (≤20 streams) or `ctx.audience.eligible({ streamId, minimumMinutes: 5, minimumMessages: 1 })` (≤40 viewers meeting both thresholds). Keep filters when passing `nextCursor`.
- Grant `currencies: { stars: ["rules", "setChat"] }` to pause chat via `ctx.currencies.stars.setChat({ enabled: false, expectedRevision: revision })`. Read `rules()` first and after conflicts. Grant `setWatchTime` separately. Studio pauses override both.

### Pay shared points

Grant each operation for one definition and platform. With `ctx.providers.points` choose the payout scope.

- One page uses `previewBulk` then `updateBulk` with the approved token, exact IDs and stable page transaction ID. Reuse all three on retry.
- All pages use `awardAudience` with `snapshot: page.snapshot`, resolved account, stable job ID and pinned review mode. For balances use `awardCutoff`. Check `total` and `plannedPoints` before `commitPayout`. Recover via `payoutJob` after restart. On conflict approve a fresh `reviewRemaining`. Cancellation preserves prior credits.

### Spend a currency

For Twitch grant `settings: true` and `currencies: { stars: ["spend"] }`. Match `event.channel_id` to `settings.channel` and require stable IDs. Retry `await currencies.stars.spend({ userId: event.userId, amount: 2, transactionId: event.message_id })` unchanged. Insufficiency also persists. Check for refunds. Replays return recorded balances, `get` reads current balances. History stays intact.

For atomic delivery match a unique `deliveryKey` to an `automation-state` source and supply `delivery: { name: event.name }`. Narrow with `isCurrencyDelivery` from `@stream3/plugin/overlays`. Publish immediately when idle, then ≥8 seconds apart. Up to 64 pending effects per currency survive restarts. Full queues reject before charging. Pausing blocks earnings and spends and refunds pending deliveries. Publication cannot prove OBS playback. Owners can refund missed effects.

In isolated Live set `now`, synthetic Twitch account and `channel`, plus `tracking: ["twitch"]`. Repeat `await live.presence({ platform: "twitch", streamId: "s1", userIds: ["2001"] })` after `await live.advance(60000)`. End with `ended: true`.

For Kick and YouTube, pass only the platform and stream ID to mark a broadcast live, as in `await live.presence({ platform: "youtube", streamId: "video1" })`. Only chat contributes attendance. Set `chat.channelId` to the YouTube live chat ID. Messages default to the selected video. Set `chat.broadcastId` to another video ID to simulate a monitored chat that earns no live-only credit.

## Reserve shared points

List the definition in `resources.sharedBalances`. Pin `points.reserve` and `points.settle` to it and `appId`. Persist positive reservations by viewer and transaction ID. Insufficient results replay. Commit or refund before reset or removal. Allow refund headroom. Starting balances affect only new/reset accounts.

After removal use **Apps → Review reserved points**. Verify uncertain deliveries first. Local refunds cannot reverse external rewards.

## Search Studio quotes

Use `ctx.operations.invoke("quote.search", { by: "text", query: '"the answer" Douglas' })` for words and quoted phrases across quote and author. Empty searches draw from all. Use string IDs or positions (one-based, negative from end). Before `quote.remove`, check match, moderator role and separate grant. Supply `String(result.quote_id)` and `expectedRevision: String(result.quote_revision)`.
