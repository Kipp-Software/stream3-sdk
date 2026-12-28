// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { actionSubmission, createClient } from "@stream3/sdk";

const { STREAM3_URL, STREAM3_TOKEN, STREAM3_CELSIUS = "20" } = process.env;
if (!STREAM3_URL || !STREAM3_TOKEN)
  throw new Error("Set STREAM3_URL and STREAM3_TOKEN for the paired companion.");
const celsius = Number(STREAM3_CELSIUS);
if (!STREAM3_CELSIUS.trim() || !Number.isFinite(celsius))
  throw new Error("Set STREAM3_CELSIUS to a finite number.");
const client = createClient({ url: STREAM3_URL, token: STREAM3_TOKEN, transport: "http" });
try {
  // Installation remaps the manifest ID to a host-local ID. Use only this grant's action.
  const { actions } = await client.actions.list();
  const [action] = actions;
  if (actions.length !== 1 || action.name !== "Companion temperature reading")
    throw new Error(
      "Pair this program with the Temperature companion app and deploy its manual action.",
    );
  if (!action.enabled) throw new Error("Enable the Companion temperature reading action.");
  const submission = actionSubmission(action.id, { celsius });
  console.log("Request ID", submission.requestId);
  const receipt = await client.actions.run(submission);
  if (!receipt.runId) throw new Error("The request was accepted without starting a run.");
  const outcome = await client.runs.wait(receipt.runId);
  if (outcome.status !== "completed") throw new Error("Action ended with status " + outcome.status);
  console.log("Completed temperature reading", outcome.runId);
} finally {
  client.close();
}
