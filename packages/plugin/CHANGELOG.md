# Changelog

## 0.0.1-beta4

- [Let the installer choose a production target](docs/actions.md#choose-a-production-target). A single connection setting can supply both the scene picker and a script's operation grant. Workflow steps and event triggers can reference a production setting. A scene picker supplies its own target.
- [Follow a specific OBS Studio connection](docs/integrations.md#choose-a-production-event-source) in an event trigger. Omit the target for built-in production. Remove vendor triggers and update stream status handling for acknowledgement-only results.
- Get completion for `native` and declared OBS connection settings in operation permissions. TypeScript catches misspelled references and settings for other providers at `plugin.action`.
- Reusing an options object across OBS triggers now preserves the selected event and its payload type. Rebuild affected ZIPs to pick up the fix.
- Keep image capture on a dedicated built-in target setting. Published overlays can play through stream3 or a browser source in OBS Studio.

## 0.0.1-beta3

First release of the TypeScript authoring package for stream3 app format 1 under the [Apache License 2.0](LICENSE).

- Define actions, event triggers, settings, permissions and overlays with typed helpers. Validate manifests and isolated Live scenarios with the included JSON schemas.
- Start with one of six [examples](README.md#run-your-first-plugin) covering chat, actions, overlays, media, HTTP integrations and paired companions.
- Install the matching `@stream3/plugin-tools` version for the CLI, compiler, preview and tests. The authoring package has no runtime dependencies.
