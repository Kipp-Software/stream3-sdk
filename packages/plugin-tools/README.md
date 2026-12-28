# @stream3/plugin-tools

Use Node.js 26+ to compile, check, preview, test and pack stream3 plugins. The CLI pins matching versions of the authoring SDK and tools.

```sh
pnpm dlx --package=@stream3/plugin-tools stream3 init my-plugin --id alice.greeting
cd my-plugin
pnpm install
pnpm exec stream3 doctor
pnpm run typecheck
pnpm test
pnpm run build
```

Use `@stream3/plugin-tools/tooling` for build and preview APIs and `@stream3/plugin-tools/testing` for QuickJS and isolated Live fixtures. See the [authoring guide](https://github.com/Kipp-Software/stream3-sdk/blob/main/packages/plugin/README.md). Keep tools in development dependencies. Ship the reviewed `dist/plugin.zip` to streamers.
