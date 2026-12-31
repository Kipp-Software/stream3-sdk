# @stream3/sdk

Use Node.js 26+ on the stream3 host. Install with `pnpm add @stream3/sdk` or `npm install @stream3/sdk`. The package ships ES modules and TypeScript declarations.

## Connect and list actions

1. In **Automations → Data & sharing → Shortcuts & controls → Developer API**, enable the listener, save and create an HTTP grant for a deployed manual action.
2. Add `.env` to `.gitignore`. Save the displayed URL and token in `.env`.

```dotenv
STREAM3_URL=http://127.0.0.1:7475
STREAM3_TOKEN=your-grant-token
```

Save `list-actions.mjs`.

```js
import { createClient } from "@stream3/sdk";

const client = createClient({
  url: process.env.STREAM3_URL,
  token: process.env.STREAM3_TOKEN,
});

try {
  const { actions } = await client.actions.list();
  console.table(actions);
} finally {
  client.close();
}
```

```sh
node --env-file=.env list-actions.mjs
```

Set `STREAM3_ACTION_ID` to an enabled action ID in `.env`.

```sh
node --env-file=.env node_modules/@stream3/sdk/examples/run-action.mjs
```

## Choose an API

Check `client.system.capabilities()` first. Follow the [run](examples/run-action.mjs), [cancel](examples/cancel-run.mjs) and [typed operation](examples/operations.mjs) examples. Discover permitted IDs with `client.operations.list()` and schemas with `describe(id)`. Narrow dynamic IDs before calling `operationSubmission`. Read results only on completion.

- [Choose the built-in engine or a named OBS Studio connection](docs/controls.md#choose-a-production-target)
- [Edit actions, triggers and accounts](docs/controls.md)
- [Query viewers and award points](docs/audience.md)
- [Subscribe and resume](docs/events.md)
- [Pair companions and deliver commands](docs/companions.md)
- [Bind devices and speech](docs/devices.md)

For variables use `client.variables.get(scope, key)` and `client.variables.mutate(variableMutation(scope, key, change))`.

## Timeouts and retries

Persist submissions before sending. On timeout check `client.requests.get(submission.requestId)` before retrying unchanged. New IDs risk duplicate execution. The SDK never retries mutations automatically.

Requests default to 10 seconds, waits to 60. Unlimited waits (`{ timeoutMs: null, signal }`) retain request deadlines. Cancelling waits leaves runs active.

## Transports

Commands use HTTP or `transport: "websocket"` with matching grants. Events always require WebSocket. For one-way actions use `sendAction({ port, token, submission })` from `@stream3/sdk/udp`.

## Temperature companion

Review the [example](examples/companion.mjs). Grants limit API access only. Programs inherit OS permissions.

1. In an `@stream3/plugin` project run `pnpm exec stream3 init my-reader --template companion`. Install the folder or ZIP in **Apps**.
2. Deploy and enable **Companion temperature reading**. Enable the [Developer API listener](#connect-and-list-actions).
3. In **Apps**, open the installation, review the action, choose 1, 7 or 30 days, then **Grant listed access** and **Copy token once**.
4. In another local Node.js 26+ project, repeat SDK installation and `.env` setup with the Apps token. `STREAM3_CELSIUS` defaults to 20. Run the example there.

```sh
node --env-file=.env node_modules/@stream3/sdk/examples/companion.mjs
```

The example returns run ID and status only. Check uncertain requests by printed ID before resending. Keep tokens out of logs and distributions. Revoke lost or unused tokens in Apps and stop external processes separately.

[Changelog](CHANGELOG.md)
