// SPDX-License-Identifier: Apache-2.0
export const bannedPunctuation = /[\u2014\u00b7]/u;

interface CopyNode {
  value: unknown;
}
interface CopyContext {
  sourceCode: { getAllComments(): { type: string; value: string }[] };
  report(issue: { node: CopyNode; message: string }): void;
}
export default {
  meta: { name: "sdk-copy" },
  rules: {
    "no-banned-punctuation": {
      create(context: CopyContext) {
        function check(node: CopyNode, value: unknown) {
          if (typeof value === "string" && bannedPunctuation.test(value)) {
            context.report({
              node,
              message: "Rephrase copy containing an em dash (U+2014) or middle dot (U+00B7).",
            });
          }
        }

        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (comment.type === "Block" && comment.value.startsWith("*")) {
                check(comment, comment.value);
              }
            }
          },
          Literal(node: CopyNode) {
            check(node, node.value);
          },
          TemplateElement(node: { value: { cooked: string | null } }) {
            check(node, node.value.cooked);
          },
          JSXText(node: CopyNode) {
            check(node, node.value);
          },
        };
      },
    },
  },
};
