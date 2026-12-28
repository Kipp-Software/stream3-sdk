# @stream3/plugin

Build a TypeScript plugin on Node.js 26+. Streamers install one reviewed ZIP in Apps. See the [runtime and task index](docs/reference.md).

## Run your first plugin

```sh
pnpm dlx --package=@stream3/plugin-tools stream3 init my-plugin --id alice.greeting
cd my-plugin
pnpm install
pnpm exec stream3 doctor
pnpm run typecheck
pnpm test
pnpm run dev
```

Open the printed URL. Edit [the banner](examples/starter/src/banner.ts) to preview fictional Twitch chat. Stop with Ctrl-C.

Choose a new directory and stable lowercase ID. Use `--template` at `init`. Scaffolds pin the SDK, tools and TypeScript. For an existing project run `pnpm add -D @stream3/plugin @stream3/plugin-tools` with matching versions. Import testing and build APIs from `@stream3/plugin-tools/testing` and `@stream3/plugin-tools/tooling`.

- [starter](examples/starter/src/plugin.ts) combines chat and a manual action.
- [overlay](examples/overlay/src/banner.ts) remembers local preferences. [media](examples/media/src/plugin.ts) supports replacement artwork.
- [integration](examples/integration/src/plugin.ts) binds an owner secret to a fixed HTTP request. See [mock responses](examples/integration/stream3.samples.json).
- [companion](examples/companion/src/plugin.ts) pairs a local program. `managed` bundles a reviewed Node program with a checksum.

## 1. Write an action

Compare the [action template](examples/action/src/plugin.ts) with its [fixtures](examples/action/stream3.samples.json). Keep declarations static in `src/plugin.ts` and reusable functions under `src/`. Each invocation starts fresh in QuickJS. Actions default to a manual trigger. Return a JSON object to continue or `undefined` to stop.

## 2. Respond to an event

In a fresh action project replace `src/plugin.ts` to count quotes on follow.

```ts
import { definePlugin, setting, twitch } from "@stream3/plugin";

const plugin = definePlugin({
  id: "alice.followers",
  name: "Welcome followers",
  author: "Alice",
  version: "1.0.0",
  settings: {
    greeting: setting.text({ label: "Greeting", default: "Welcome", maxLength: 64 }),
  },
});

export default plugin.withActions({
  greet: plugin.action(
    {
      name: "Prepare a greeting",
      trigger: twitch.follow,
      settings: true,
      permissions: ["quote.count"],
    },
    async (ctx) => {
      const name = ctx.event.name ?? "friend";
      const { quote_count } = await ctx.providers.quote.count();
      return { message: `${ctx.settings.greeting} ${name}`, availableQuotes: quote_count };
    },
  ),
});
```

To [send chat](docs/actions.md#connect-a-handler-to-a-native-step), grant the operation separately and pass `result.field("message")` to `onContinue`.

Replace `stream3.test.json` at the project root. Mock the settings read first.

```json
{
  "tests": [
    {
      "action": "greet",
      "trigger": 0,
      "input": { "name": "Ada" },
      "calls": [
        {
          "method": "operations.invoke",
          "input": {
            "operation": "core.community-settings",
            "input": { "appId": "alice.followers" }
          },
          "result": { "values": { "greeting": "Welcome" } }
        },
        {
          "method": "operations.invoke",
          "input": { "operation": "quote.count", "input": {} },
          "result": { "quote_count": 5 }
        }
      ],
      "expect": {
        "type": "continue",
        "output": { "message": "Welcome Ada", "availableQuotes": 5 }
      }
    }
  ]
}
```

## Check, test and distribute

Run `pnpm run check` for static review and `pnpm test` for [fixtures](docs/testing.md). Guest errors map to TypeScript locations.

```sh
pnpm run build
pnpm exec stream3 inspect dist/plugin.zip
```

Review grants, files and checksum. Distribute [only the ZIP](docs/publishing.md). Keep `dist/maps/` local. In Apps, configure accounts and settings, then deploy and enable actions. Add [components](docs/overlays.md) to a draft overlay and publish separately.
