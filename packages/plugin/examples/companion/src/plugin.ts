// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

const plugin = definePlugin({
  id: "example.companion",
  name: "Temperature companion",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
  companion: {
    name: "Temperature reader",
    description:
      "A separate Node.js program sends one temperature reading to the manual action and waits for completion.",
    url: "https://github.com/Kipp-Software/stream3-sdk/blob/main/packages/sdk/README.md#temperature-companion",
    protocol: 1,
    platforms: ["darwin-arm64", "win32-x64", "linux-x64"],
    transport: "http",
    permissions: [
      {
        actionId: "reading",
      },
    ],
  },
  host: {
    requires: ["actions", "companion"],
  },
});

export default plugin.withActions({
  reading: plugin.action(
    {
      name: "Companion temperature reading",
      arguments: { celsius: { type: "number", required: true } },
      output: "temperature",
    },
    async (ctx) => {
      const { celsius } = ctx.arguments;
      return { celsius, fahrenheit: (celsius * 9) / 5 + 32 };
    },
  ),
});
