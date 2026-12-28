// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { actionSubmission } from "@stream3/sdk";
import { runManagedCompanion } from "@stream3/sdk/companion";

// Send one synthetic temperature. Keep the managed session healthy until the owner stops it.
await runManagedCompanion(async ({ client, signal }) => {
  const { actions } = await client.actions.list();
  if (
    actions.length !== 1 ||
    actions[0].name !== "Companion temperature reading" ||
    !actions[0].enabled
  )
    throw Error("Deploy the temperature action and review its grant");
  const receipt = await client.actions.run(actionSubmission(actions[0].id, { celsius: 20 }));
  if (!receipt.runId || (await client.runs.wait(receipt.runId, { signal })).status !== "completed")
    throw Error("Temperature reading did not complete");
  if (!signal.aborted)
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
});
