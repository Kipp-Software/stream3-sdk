# Subscribe and resume events

Start with the [action and variable](../examples/events.mjs) or [automation](../examples/automation-events.mjs) subscriber. Request event access and narrow multiple types on `event.type`.

## Acknowledge and recover

1. Deduplicate by event ID. Persist each effect before `await delivery.ack()` in delivery order. Acknowledge unrelated events too.
2. Save confirmed `subscription.cursor` or use `client.events.subscribe(filter, { onCheckpoint })`. Checkpoints also advance past unrelated traffic without outstanding deliveries. Serialize durable saves.
3. Resume with the saved cursor, same grant and filter. Refresh baselines on `EventReplayGapError`. If all 16 WebSocket requests time out or cancel unanswered, subscriptions close. Reconnect and [check receipts](../README.md#timeouts-and-retries).

## Select events for replay

Use `developerAutomationEventCatalog` for grant resources.

- `core:custom` requires exact `{ type: "custom", name: "score" }`. Discover shared schemas with `client.catalog.customEvent("score")`. Shared objects and lists expose all contents.
- `webhook:custom` requires `{ type: "webhook", sourceId, name: "merch.order" }`. Check optional `fields.shared`. Raw requests stay private.
- Grant `schedule.fired` for timers and cron. Missing runs have null ID. Grant `step.lifecycle` per action and correlate run and step with published revision. `action.lifecycle` identifies matched triggers. Neither exposes step values.
- Specialized OBS events omit raw bodies. Grant `obs:obs.protocol` separately. Both can deliver the same observation. Use one source per effect.

## Resume stream observations

Apply `streams` from `await client.events.watchStreams()` before consuming `changes` at the same cursor. Close changes in `finally`. Require start and end grants or approved presence. Check provider, account, session, visibility and freshness. Concurrent audience differs from recent chat activity.

## Watch integration and OBS connections

In **Developer API → Automation event access**, grant `obs:obs.connected` and `obs:obs.disconnected` for each [production target](controls.md#choose-a-production-target) you monitor. These events report the control connection. Grant `obs:obs.stream` separately to observe stream changes.

`await client.connections.watch()` combines a snapshot with all granted automation changes. Match rows with `provider === "obs"` by `id`. On OBS events, use `event.data.resource.connectionId` to distinguish `native` from a named OBS Studio UUID. Refresh the snapshot on connection changes or gaps.

## Follow paired feeds

Check `event.data.feed` on `variable.changed`. Null values mean redaction. With read access use `client.variables.readVersion(event)` and ignore `matched: false`. Test metadata with `temporaryVariableEvent("job", { feed: "jobs" })`.
