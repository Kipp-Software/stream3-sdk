# Temperature companion

Install, deploy and enable **Companion temperature reading**. Enable Developer API in Automations. In Apps, review the action and duration, grant access and copy the token once.

In a separate trusted Node.js 26+ project install `@stream3/sdk`. Set `STREAM3_URL` and `STREAM3_TOKEN` there only. Run `node node_modules/@stream3/sdk/examples/companion.mjs` to send one reading. The companion reports run ID and completion. Conversion stays in the action.

Revoke access in Apps and stop the program separately.
