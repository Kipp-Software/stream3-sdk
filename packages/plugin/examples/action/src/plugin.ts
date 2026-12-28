// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

const plugin = definePlugin({
  id: "example.action",
  name: "Temperature conversion",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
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
