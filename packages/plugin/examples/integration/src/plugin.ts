// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

const plugin = definePlugin({
  id: "example.integration",
  name: "Service status",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
  settings: [
    {
      key: "token",
      type: "secret",
      label: "Service access token",
      description: "Enter a token for the server reviewed at installation.",
      required: true,
    },
  ],
  requests: [
    {
      id: "status",
      url: "https://api.example.com/status",
      method: "GET",
      setup: {
        kind: "test",
      },
      select: {
        title: "status.title",
      },
      secret: {
        settingKey: "token",
        location: "header",
        name: "Authorization",
        scheme: "bearer",
      },
    },
  ],
});

export default plugin.withActions({
  status: plugin.action({ name: "Check service status", requests: ["status"] }, async (ctx) => {
    const response = await ctx.requests.status({});
    if (response.status !== 200) throw Error("The service returned an unexpected status");
    return { title: String(response.fields.title ?? "Unknown") };
  }),
});
