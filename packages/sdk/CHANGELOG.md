# Changelog

## 0.0.1-beta4

### Upgrading from beta3

- Recreate production grants for the [built-in engine or a named OBS Studio connection](docs/controls.md#choose-a-production-target). Pass `native` or the granted UUID on each operation.
- `obs.stream-state` now returns only `acknowledged`. Read `obs-read.status` separately for output state. `obs.media` accepts `play`, `pause`, `stop` and `restart`.
- Match [production events](docs/events.md#watch-integration-and-obs-connections) by connection ID. The optional `engine_protocol_version` replaces the previous WebSocket metadata. Scene lists, scene item visibility and input mute events include the corresponding UUIDs. Remove subscriptions to `obs:obs.vendor` and filters for retired protocol events such as `VendorEvent` and `CustomEvent`.

## 0.0.1-beta3

The SDK and examples now use the [Apache License 2.0](LICENSE). Existing `@stream3/sdk` and `@stream3/sdk/udp` imports still work. Install `@stream3/plugin` and `@stream3/plugin-tools` separately to author plugins.

### Upgrading from beta2

- For `core-control` operations, replace numeric trigger and step indexes with `triggerId` or `stepId`. Pass the observed `expectedRevision` when editing an action, trigger or step. Group state changes require the reviewed `expectedSelection`. See [controls](docs/controls.md#edit-triggers-steps-and-groups).
- `operationSubmission()` rejects unknown input fields before sending. Pass one specific connection ID for connection operations and omit it for other operations.
- Grant `core:custom` events by name with `{ type: "custom", name }`. Existing host grants no longer cover them.

### New APIs and fixes

- Watch action catalogs, streams and connections from a snapshot and resume [event subscriptions](docs/events.md) from a saved checkpoint. When all 16 WebSocket requests are abandoned, the socket closes so the next request can reconnect.
- [Pair a Node companion](docs/companions.md) with an installed plugin, call typed actions and process ordered commands with a durable receipt journal. Try the [temperature example](examples/companion.mjs).
- [Track devices and bind buttons](docs/devices.md) by stable hardware ID. Companion programs can also manage speech playback.
- [Query audience history](docs/audience.md), preview points changes, resume payouts and manage viewer data in batches.

## 0.0.1-beta2

- `runs.wait()` and `operations.wait()` now keep their default 60-second deadline when you pass an `AbortSignal`. To wait until completion or cancellation, pass `{ timeoutMs: null, signal }`. Individual requests still use the client timeout.
- Cancelling or timing out a WebSocket request now keeps its slot reserved until Live replies or the socket closes. Late replies and malformed responses with a matching request ID are isolated from other calls.
- Closing an event subscription, leaving its iterator, or aborting setup now releases the subscription on its original connection, even when all 16 request slots are occupied. Repeated `close()` calls wait for the same cleanup.
- The client captures its connection settings at creation and validates response envelopes over both HTTP and WebSocket.
- The event examples exit successfully on Ctrl-C and report replay gaps and unexpected stream failures with a nonzero exit status.

## 0.0.1-beta1

First Node.js SDK for the stream3 Developer API v1. Requires Node.js 26 or later and a stream3 build with the Developer API and event subscriptions. This beta supports local Node.js scripts. LAN clients and hosted browsers are unsupported. Pin the exact SDK version if you depend on a beta API.

### Actions, operations, and variables

- List and run deployed manual actions over HTTP or WebSocket. Submit one-way action requests over loopback UDP.
- Look up a submission by request ID. Check status, wait for completion, or cancel a run created by your grant.
- Discover allowed automation operations and their JSON schemas. Call operations with typed inputs and read typed results. Grants can restrict the operation, resource, connection, and input values.
- Use portable catalog IDs, literal JSON calculation operands, persistent signal waits, and actions with embedded scripts. Author and deploy scripts in Studio before invoking them through the SDK.
- Read, set, delete, or increment saved and temporary variables in global and viewer scopes. Use compare-and-set for conditional updates and receipts to recover the result.

### Events

- Subscribe to action status changes, variable changes, and automation events with host, account, or connection grants. Account-scoped events include Twitch, Kick, and YouTube.
- Read typed event payloads generated from the event schemas. Acknowledge events in order and resume from a confirmed cursor. A replay gap signals that the requested history is unavailable.

### Package and tooling

- Dependency-free ES modules, TypeScript declarations, documented client options, generated operation and event references, and source maps with embedded source.
- Stable API error codes and transport request IDs. The SDK snapshots requests before sending and verifies the run's operation before returning a typed result. SDK transports and embedded scripts use the same JSON encoding.
- Runnable examples for actions, operations, cancellation, and events.
