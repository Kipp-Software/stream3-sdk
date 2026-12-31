# Changelog

## 0.0.1-beta4

- Build and test plugins against the production model with a built-in engine and named OBS Studio targets. The compiler and isolated Live resolve installer-selected triggers, workflow steps, scene pickers and script grants consistently.
- For [offline tests](../plugin/docs/testing.md#test-a-trusted-node-module), replace older connection labels with `native` or an OBS Studio connection UUID. Rebuild existing ZIPs after reviewing their grants and event filters.

## 0.0.1-beta3

First release of the stream3 plugin CLI and development APIs under [AGPL-3.0-or-later](LICENSE).

- Create a TypeScript project with `stream3 init`, check its setup with `stream3 doctor` and preview changes with `stream3 dev`.
- Test handlers in QuickJS and run scenarios in an isolated Live runtime. Import test helpers from `@stream3/plugin-tools/testing` and build and preview APIs from `@stream3/plugin-tools/tooling`.
- Build an installable ZIP and inspect its files, permissions and checksum. Generated projects and ZIPs include the Apache License 2.0 for bundled SDK code and original examples.
