# Node companions

## Pairing, commands and feeds

Connect with the [Apps token](../README.md#temperature-companion). Check `client.system.capabilities()` for approved actions, writers, [feed reads and events](events.md#follow-paired-feeds). Call `client.companion.status()` even when idle for backlog and Apps connection tests. **Drain before disabling or replacing writers or paired actions.** Deployment discards pending commands.

## Supervise listeners

```ts
import { once } from "node:events";
import { createServer } from "node:http";

await client.companion.supervise(async (signal) => {
  await using server = createServer((_req, res) => res.writeHead(404).end());
  server.listen({ host: "127.0.0.1", port: 0, signal });
  await once(server, "close");
});
```

Supervision checks grants at startup and five seconds after each successful response. Pass the signal to all work and return after cleanup. Loss of contact requires explicit restart. Recheck each privileged call.

## Deliver ordered commands

Use one serial consumer and persistent journal per pairing. Supply a destination that honors cancellation and deduplicates by command ID.

```js
import { createCommandConsumer, openCommandJournal } from "@stream3/sdk";

const journal = openCommandJournal("player-receipts.sqlite");
try {
  const consume = createCommandConsumer(client.companion, {
    journal,
    apply: async ({ id, feed, value }, signal) => {
      if (feed !== "buttons") return "rejected";
      await player.send(value, { id, signal });
      return (await player.confirm(id, signal)) ? "completed" : "unknown";
    },
    reconcile: async ({ id }, signal) =>
      (await player.confirm(id, signal)) ? "completed" : "unknown",
  });
  const outcome = await consume();
  if (outcome.status === "uncertain") console.warn(outcome.id, outcome.stage);
} finally {
  journal.close();
}
```

Poll one command at a time. Live leases only the oldest for ≤15 seconds, bounded by five attempts, expiry and pairing lifetime. Full queues reject writes.

`createCommandConsumer` journals before effects. On redelivery it acknowledges recorded decisions again without repeating effects. For interrupted or unrecorded deliveries `reconcile` must verify the destination. Return `"retry"` **only after proving no effect occurred**. `"unknown"` withholds acknowledgement.

Inspect `CommandOutcome` and `journal.pending()`. Confirm operator decisions via `journal.finish`. Settled records expire. At 4,096 entries the journal blocks new effects.

## Call a paired plugin

Version required manual keys and arguments from `pnpm exec stream3 contract dist/plugin.zip` with the companion.

```ts
import { defineAppContract } from "@stream3/sdk";

const thermometer = defineAppContract({
  id: "demo.contract",
  actions: { report: { celsius: { type: "number", default: 0 } } },
});
const panel = await client.apps.connect(thermometer);
const submission = panel.submissions.report({ celsius: 20 });
const receipt = await client.actions.run(submission);
if (receipt.runId !== null) await client.runs.wait(receipt.runId);
```

Discovery uses package ID and stable keys. `exclusive: true` rejects extra actions. For retries preserve the exact submission.

## Send adapter events

Import `companionEvent` from `@stream3/sdk`. External IDs cannot deduplicate rebuilt submissions.

```js
const submission = companionEvent(actionId, {
  adapter: "local_demo",
  event: "chat",
  id: "example-12",
  fields: { display: "Pilot", message: "Hello" },
});
const receipt = await client.companion.emit(submission);
```

Validate `ctx.arguments.customEvent`. The host supplies `ctx.companion` independently. Pairing confers no moderation or provider identity.

## Managed companions

Follow the [managed entry point](../examples/managed.mjs) and `ManagedContext` from `@stream3/sdk/companion`. Bundle dependencies into one `.mjs`, hash after build and declare `companion.managed`. Describe OS access. Apps requires separate trust.

Reserve stdin/stdout for Studio. Keep tokens out of logs and storage. Use the session signal for background work and command signals for individual effects.

```js
await runManagedCompanion(async ({ consume }) => {
  await consume({ apply, reconcile });
});
```

Use [one consumer](#deliver-ordered-commands) per helper. After an unknown effect, the helper can call `reconcile` once on redelivery of the same ID. If redelivery is unavailable or the outcome remains unknown, the helper pauses for owner review before applying another command. Commands may expire meanwhile. Uninstall removes the installation’s SQLite journal.

Choose **Retry command** only after confirming the previous attempt had no effect. The helper retries that ID on redelivery. If the command expires or Live moves to another command first, the helper records the skipped command as rejected.

Studio owns only the direct child. Stop subprocesses on abort. Sessions allow three automatic crash restarts and end on Studio exit or after eight hours. Each new session requires fresh consent.
