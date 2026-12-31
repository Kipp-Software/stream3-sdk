# Validate and test locally

Run `pnpm exec stream3 check` for declarations and bundles. Import test helpers and types from `@stream3/plugin-tools/testing`, build and preview helpers from `@stream3/plugin-tools/tooling`.

## Test a guest step

`init` copies [starter tests](../examples/starter/stream3.samples.json) to `stream3.test.json`. Keep it outside the manifest. Run `pnpm test` for one QuickJS step per case (default index 0). See `PluginFixtures` and the [HTTP mock](../examples/integration/stream3.samples.json).

Await calls serially. Mock exact inputs in order with `result` or synthetic `error` (nonblank, ≤2,000 characters). Replace `result` with `"error":"HTTP 429"` to test a rejection. Missing selected scalars on success return `null`. Uncaught errors, unauthorized or mismatched calls fail.

### Test times and random choices

`"clock":{"now":1735689600000,"random":[0.25]}` fixes implicit dates per test (Unix ms). Consume all supplied draws in order (≤1,024, 0 inclusive to 1 exclusive).

### Test a trusted Node module

Pass the plugin export, guest double and installation bindings.

```js
const bindings = { studio: "native" };
const result = await toGuestHandler(plugin, "show", bindings)(guest);
const ctx = await toActionContext(plugin, "show", guest, bindings);
```

`settings: true` reads during adaptation. For lazy settings call `await ctx.settings()`.

## Use catalog event samples

`stream3 samples my-plugin --strict` lists native samples and exits 1 on missing or unmatched events, including disabled triggers. Use `triggerSamples(app)` or `eventSample(trigger, overrides)` from tooling.

Without an installation, `stream3 samples` and `triggerSamples(app)` use `native` for OBS pickers such as `$studio`. An explicit connection UUID stays fixed. For a guest test, set `"bindings":{"studio":"native"}` or supply a named OBS Studio UUID in `bindings.studio`.

Set zero-based `trigger` for workflows, multiple triggers and chat. Single manual, timer, cron and `plugin.action` event triggers default to 0. Supply `stored` for conditions and `results` for previous outputs. Automatic routes exclude caller arguments and paired origins.

- `sample` merges overrides. For Twitch reward `add`, try `"input":{"rawInput":"Hello","rewardName":"Speak"}`. Automatic rewards and power-ups can use `userInput`. Replace nested predictions whole. Use numeric account ID strings for subscriptions.
- `exact` requires complete provider fields, preserves omissions and checks routing.
- Guest-only `step` bypasses routing. Omit `trigger` and `stored`.

### Checking release coverage

`stream3 coverage --strict` fails on uncovered enabled scripts, triggers or continuations. Raw cases count separately.

## Preview a component

`stream3 preview` serves one build, `stream3 dev` reloads edits. Both use loopback (optional `--port 8181`), bundled media and sandboxed frames without live data. Trust the code first. Override [public samples](overlays.md#preview-with-a-sample) locally with `components.banner.data` (all inputs) and declared `properties`.

On CSS-only saves, `stream3 dev` reuses the TypeScript program while the source files and their dependencies are unchanged. It still validates the CSS, runs guest tests and rebuilds the preview.

`await capturePluginFrame("my-plugin", "banner", page)` captures PNG after sample acknowledgement and two frames, then closes the server. Manage Playwright page, browser and media timing yourself.

## Simulate review and routing in memory

```js
const { bytes } = await buildPlugin("my-status", "status.zip");
using host = createPluginFixture({ now: 0 });
const review = await host.review(bytes);
console.log(review.added, review.removed);
await host.install(bytes, review);
host.configure({ secrets: { token: true } });
console.log(host.activate({ live: true }).routes);
```

Reinstall resets pairing. Added permissions clear secret flags. Reactivate explicitly. Test `const grant = host.pair()` via `grant.invoke(action, args)` and `grant.revoke()`.

For an OBS trigger bound to `$studio`, call `host.configure({ values: { studio: "native" } })` before activation or use a named OBS Studio UUID. Generated events use that target. Dispatching an event from another target skips the trigger.

Inspect routes with `host.event(action, index, overrides)`, `host.dispatch(input)` or `host.advance(ms, { live, messages })`. Operations never execute. Activation checks immediate timers and matching cron once. Advances check at the new time. Catch-up scans ≤1 day and admits ≤16 matches per tick. Fixed timers fire after their interval once eligible, resetting interval and message count.

## Run a ZIP in isolated Studio and Live

Build the starter and save `scenario.json` outside the ZIP. See `LiveScenario` or `@stream3/plugin/live-schema`.

```json
{
  "cases": [
    {
      "input": { "action": "convert" },
      "expect": {
        "status": "completed",
        "steps": ["script"],
        "outputs": { "0": { "fahrenheit": 32 } }
      }
    }
  ]
}
```

`pnpm exec stream3 test-live dist/plugin.zip scenario.json` checks installed admission, queues, ordered steps and exact outputs. The disposable child approves initial permissions and activates selected actions. Run ≤100 serial cases, one admission each. Reports redact payloads. Use synthetic IDs and secret key names only. Verify real delivery, signatures, devices, files and playback separately.

- Pin `accounts` to picker settings (positive decimal Twitch/Kick IDs, YouTube channel ID). Use `connections` to supply offline scenes per target. Use `native` for stream3 and a different UUID for each OBS Studio fixture. Bind the same ID in the setting and operation double. A resolved workflow step omits `connectionId` for native production. Synthetic roles confer no authority.
- Seed ≤128 public variables, 64 collection entries (revision 1), 32 groups with 128 total memberships, quotes and platform-scoped points. Keys must be unique per scope. `observeEvents` adds ≤12 distinct passive listeners. Omit to test zero subscribers.
- `now` fixes wall clocks. `advance` moves cooldowns and leases. Timeouts and delays remain real. `restart: true` reopens durable state before advance, settings, providers and doubles. Retained messages, rewards and doubles expire.

### Match external calls

Queue ordered `providerDouble` calls or exact resolved `LiveDouble.step` values. Supply `result` or `reject: true` except synthetic Twitch chat success. Unmatched external calls fail. Each process records 256 calls.

- For `community-request` return `{status:200, body:{status:{title:"Ready"}}}` to test projection. Hue uses a synthetic bridge via `secretKeys` and `body:{confirmed:true}`.
- Stub `calculate.random` with `result:{draw:0.25}` before bounds and rounding. Unmatched draws remain random.
- Match file reads with `result:{text:"Hi",bytes:2}`, Stream Deck titles with `result:{sent:true,matched:1}`. Check provider-specific fields against the typed operation.

### Test a session

For [companion](../examples/companion/src/plugin.ts) ZIP bytes import `createClient` and `actionSubmission` from `@stream3/sdk`.

```js
await using live = await startLiveTest(bytes);
const grant = await live.pair();
const client = createClient(grant);
try {
  const [action] = (await client.actions.list()).actions;
  const submission = actionSubmission(action.id, { celsius: 10 });
  const { runId } = await client.actions.run(submission);
  console.log((await live.wait(runId)).status);
} finally {
  client.close();
  await live.revoke(grant.grantId);
}
```

With fixed time set `expiresAt` within 60 seconds of test time and align consumer clocks. Wait for durable progress with `live.wait(id,{until:{step:0,status:"complete"}})`. After `await live.restart({interrupt:true})`, reconnect with `createClient({...grant,url:await live.developerUrl()})`. Check `client.requests.get(submission.requestId)` before retrying. Never log tokens.

`live.run` waits for one terminal run. Use `live.submit` for duplicates or multiple matches. Requeue doubles with `live.expect` and inspect `live.transcript()`. Review added permissions before `live.update(bytes,{approvedPermissions})`.

### Check exact events and durable outcomes

```js
const fields = twitchChatFields({
  accountId: "123",
  messageId: "m1",
  userId: "42",
  name: "Ada",
  firstMessage: true,
  text: "hi",
});
const reply = providerDouble({
  operation: "chat.send",
  input: { provider: "twitch", text: "Hello Ada" },
});
await testLivePlugin(bytes, {
  accounts: { twitch: "123" },
  cases: [
    {
      input: exactEvent("twitch:stream3.twitch.chat.message", fields),
      doubles: [reply],
      expect: { action: "message", status: "completed" },
    },
  ],
});
```

Use `triggerInput(app,"message",0,fields,"exact")` for compiled triggers. Mock `core.broadcast-snapshot` for the selected account, including `unknown`.

- Use `live.setProviders({messages:[message],twitchRewards:[]})` to replace only those feeds. Pass IDs to `live.run({control:"highlight",confirmed:true,fields:{chosen:"twitch:123:m1"}})`. Live checks confirmation, revision and current choices. Private lobby whispers use `text:"[private]"`.
- `live.run({chat:message})` retains and routes fresh message IDs. Include YouTube chat `channelId`. For Twitch deletion use a UUID and match `delete-message` with `result:{status:"deleted"}`.
- Verify saved state via `expect.variables`, `expect.collections`, `expect.points` or matching session assertions. For example, `await live.assertCollections([{collection:"scores",key:"Ada",revision:1,value:42}])`. `absent:true` differs from null. `live.assertTarget` verifies the selected child run or timer.
