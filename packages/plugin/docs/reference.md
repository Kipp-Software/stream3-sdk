# Plugin runtime reference

Start with the [project and first event](../README.md). Use `PluginDefinition` and `ActionOptions` from `@stream3/plugin` for declarations, `OperationInputs` and `OperationOutputs` from `@stream3/plugin/guest` for operation contracts.

## Choose where code runs

- [Live actions](actions.md) own authorization, queues and durable work. In isolated QuickJS persist progress through host calls. Deduplicate by `ctx.deliveryId` and retry with stable request IDs.
- [Overlays](overlays.md) render public snapshots across reloads. Only the approved player reports playback. Keep [Studio controls](studio.md) and credentials private.
- [Companions](integrations.md#pair-a-node-companion) handle persistent connections, devices and npm dependencies. Review OS access separately. Apps supervises managed programs. Independent programs own shutdown and recovery even after revocation.

## Choose a task

- [Collections, viewer jobs, loyalty and points](data.md)
- [HTTP, Hue, webhooks, provider events and connectors](integrations.md)
- [Guest fixtures and isolated installation](testing.md)
- [ZIP distribution and release feeds](publishing.md)

## Share code across actions

Import local modules under `src/` or pure `@stream3/plugin` subpaths.

- `data`, `viewers`, `audience`, `moderation` for records, verified identities and eligibility
- `economy`, `games`, `queues`, `scheduling` for settlements, draws and bounded work
- `sync`, `resources`, `chat`, `media` for paging, catalog selection and display

Use `overlays` in browsers. Run `panels`, `import` and `integrations` in trusted external processes. Build and test from `@stream3/plugin-tools/tooling` and `@stream3/plugin-tools/testing`.
