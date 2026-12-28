// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

const plugin = definePlugin({
  id: "example.starter",
  name: "Chat greeting",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
  sources: {
    chat: {
      kind: "connected",
      provider: "twitch",
      topic: "chat",
    },
  },
  components: {
    banner: {
      name: "Chat greeting",
      entry: "index.html",
      script: "src/banner.ts",
      sample: "chat.json",
      style: "banner.css",
      size: {
        width: 640,
        height: 100,
      },
      properties: [
        {
          key: "title",
          type: "text",
          label: "Title",
          default: "Welcome",
        },
      ],
      inputs: {
        message: "chat",
      },
    },
  },
});

export default plugin.withActions({
  convert: plugin.action(
    {
      name: "Convert Celsius to Fahrenheit",
      arguments: { celsius: { type: "number", default: 0 } },
    },
    async (ctx) => {
      const { celsius } = ctx.arguments;
      return { fahrenheit: (celsius * 9) / 5 + 32 };
    },
  ),
});
