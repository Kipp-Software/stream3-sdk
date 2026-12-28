// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

export default definePlugin({
  id: "example.media",
  name: "Live indicator",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
  assets: {
    signal: "signal.png",
  },
  components: {
    indicator: {
      name: "Live indicator",
      entry: "index.html",
      style: "indicator.css",
      script: "src/indicator.ts",
      assets: ["signal"],
      library: [
        {
          id: "badge",
          label: "Indicator artwork",
          accept: ["image"],
          initial: "signal",
          fit: "contain",
        },
      ],
      size: {
        width: 208,
        height: 80,
      },
      properties: [
        {
          key: "label",
          label: "Label",
          type: "text",
          default: "ON AIR",
        },
      ],
    },
  },
});
