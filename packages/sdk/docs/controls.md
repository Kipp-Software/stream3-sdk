# Account, Studio and automation controls

## Act with a reviewed account

Pin `platform.actor-get` to provider and role. For `platform.actor-control` also pin approved account, actor and action. Providers recheck moderator status at dispatch.

```js
const actor = await client.accounts.actor({ provider: "twitch", role: "bot" });
if (actor.accountId === "123" && actor.actorId === "456" && actor.canModerate) {
  const request = client.accounts.actAs(actor, {
    action: "timeout",
    userId: "789",
    duration: 120,
  });
  const receipt = await client.operations.invoke(request);
  const run = await client.operations.wait(receipt);
  console.log(run.status);
}
```

Twitch and Kick support bans, unbans and timeouts in seconds (whole minutes on Kick). YouTube permits bans and timeouts on the selected chat. Twitch `whisper` confirms acceptance only. Verify uncertain sends before retrying. Bind optional `botId` on both `core.delete-message` grant and call.

## Read a channel inventory

Pin provider and account. Use `client.accounts.user` for Twitch or Kick lookups. List pages with `roster`, `rewards`, `rewardViewers`, `broadcasts` or `powerUps`.

```js
const scope = { provider: "twitch", accountId: "123" };
for await (const page of client.accounts.roster({ ...scope, role: "vip" })) {
  console.table(page.users);
}
```

Each page checks grants and gets its own receipt. Resume within scope via `nextCursor` or `nextOffset` for power-ups. Stop at null. Refresh on repeated tokens or YouTube selection changes.

### Twitch reward counters

Grant `platform.reward-counter-get` or `platform.reward-viewers-list` for the selected account. Use verified viewer IDs.

```js
const reward = { provider: "twitch", accountId: "123", rewardId: "hydrate" };
const counts = await client.accounts.rewardCounter({ ...reward, userId: "456" });
for await (const page of client.accounts.rewardViewers(reward)) {
  for (const viewer of page.viewers) console.log(viewer.userId, viewer.userCounter);
}
```

Restart paging (≤40 rows) after viewer epoch changes. `platform.reward-viewer-reset` preserves aggregate totals. Pin one reward or grant `scope: "all"` separately, omit reward ID and explicitly choose saved, session or both.

### YouTube broadcasts

Select last monitored (`page.latestMonitoredId`) or newest published (`page.latestPublishedId`) across monitored broadcasts. Check for null before `platform.youtube-broadcast-update`.

## Choose a production target

In **Developer API → Operation access**, check **Invoke obs-read.status** and choose a **Production target**. Select **stream3 (built-in)** for the local engine or a named connection configured in **Connections → OBS Studio**. The SDK always connects to the local Developer API. Live manages the connection to OBS Studio.

Pass the exact granted `connectionId` as the third argument to `operationSubmission` for every `obs.*` and `obs-read.*` operation. Use `native` for the built-in engine. For OBS Studio use the connection UUID from `client.operations.list()`. If the connection is removed and added again, review the new ID and grant access again.

This example uses the [configured client](../README.md#connect-and-list-actions) with a single status grant.

```js
import { operationSubmission } from "@stream3/sdk";

const { operations } = await client.operations.list();
const grants = operations.filter((rule) => rule.id === "obs-read.status");
if (grants.length !== 1 || !grants[0].connectionId) {
  throw new Error("Choose one status grant");
}
const target = grants[0].connectionId;
const read = operationSubmission("obs-read.status", {}, target);
const run = await client.operations.wait(await client.operations.invoke(read));
if (run.status === "completed") console.log(target, run.result.streaming);
```

Grant `obs.stream-state` separately to start or stop streaming on that target. A completed request returns `{ acknowledged: true }`. Check `obs-read.status` for the target’s current output state and treat `streaming: null` as unknown. On `native`, this read describes the primary output. Independent destinations can be sending while it is idle. The [event grants](events.md#watch-integration-and-obs-connections) and the live status source for timers are independent of operation access.

## Resolve Studio controls by name

`await client.studio.hotkeyId(modelId, "Wave")` requires list access and one match across all pages. Pin parents when resolving VTube Studio, Meld or Voicemod targets. Separately granted writes recheck identity. Pass board and sound IDs to `core.voicemod-play`. Submission cannot confirm playback.

## Keep an action and command list current

Grant **Discover** per deployed action. Invocation, run observation and [event schemas](events.md#select-events-for-replay) need separate grants. Supply an idempotent `replaceMenu`.

```js
const { actions, changes } = await client.catalog.watch({ signal });
try {
  await replaceMenu(actions);
  for await (const delivery of changes) {
    const current = await client.catalog.snapshot({ signal });
    await replaceMenu(current.actions);
    await delivery.ack();
  }
} finally {
  await changes.close();
}
```

Snapshot and cursor share a transaction. Refresh on 409. Persist state and cursor together. Reconnect with `client.catalog.resume(cursor, { signal })`. Rebuild on replay gaps. Clear on revocation.

## Edit triggers, steps and groups

Command IDs identify chat triggers within an action. Preserve IDs on moves and assign new ones on replacement. Indexes expire with snapshots. Pin writes by action and target ID. Pass the last read or write result to guard revisions.

```js
const timer = await client.triggers.timer({ actionId: action.id, triggerId: trigger.id });
if (timer.kind === "timer" && timer.seconds !== 90) {
  const edited = await client.triggers.setInterval(timer, 90);
  if (!timer.triggerEnabled) await client.triggers.setTimerState(edited, "enabled");
}
```

Use `client.triggers.command` for chat, `client.controls.setWeight(client.controls.selectStep(action, "gold"), 3)` for choices and `setGroupState` with reviewed `commandGroup` or `group` membership. Refresh on conflicts. Never retry toggles automatically.
