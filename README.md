# stream3 developer tools

Use Node.js 26+ and matching versions of the packages you need.

- [Author a plugin](packages/plugin/README.md) with `@stream3/plugin`. Find types, helpers, schemas and examples [by task](packages/plugin/docs/reference.md#choose-a-task).
- [Build, test and pack](packages/plugin-tools/README.md) with `@stream3/plugin-tools`. Streamers install the resulting ZIP.
- [Connect a local program](packages/sdk/README.md) with `@stream3/sdk` and a Developer API grant. [Companions](packages/sdk/docs/companions.md) need separate pairing and startup.

## Work on this repository

Use Node.js from `.node-version` and pnpm from `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run lint
pnpm run format:check
```

Build the tools and their authoring dependency with `pnpm --filter @stream3/plugin-tools... run build` or the standalone client with `pnpm --filter @stream3/sdk run build`.

## Licenses

The [SDK](packages/sdk/LICENSE), [plugin authoring package](packages/plugin/LICENSE), examples and [workspace scripts](LICENSE) use the Apache License 2.0. The [plugin tools](packages/plugin-tools/LICENSE) use AGPL-3.0-or-later and include notices for bundled components.
