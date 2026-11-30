import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SimpleMarkdown } from "@/lib/markdown";
import { mentionTargetFromColorId } from "@/lib/mentions";

describe("SimpleMarkdown", () => {
  it("terminates and renders unfinished headings, quotes, and list markers safely", () => {
    const edgeCases = [
      "#",
      "# ",
      "##   ",
      "###\t",
      ">",
      "> ",
      "-",
      "- ",
      "1. ",
      "```",
      "---\n# \n- \n> \nParagraph line",
    ];

    for (const input of edgeCases) {
      const html = renderToStaticMarkup(React.createElement(SimpleMarkdown, { content: input }));
      expect(typeof html).toBe("string");
      expect(html.length).toBeGreaterThan(0);
    }
  });

  it("renders headings, checklists, code fences, and safe external links", () => {
    const sample = [
      "# Main Heading",
      "- [x] Shipped",
      "- [ ] Next up",
      "Visit [Docs](https://example.com) and `npm test`.",
      "```ts",
      "const ok = true;",
      "```",
    ].join("\n");

    const html = renderToStaticMarkup(React.createElement(SimpleMarkdown, { content: sample }));
    expect(html).toContain("Main Heading");
    expect(html).toContain("Shipped");
    expect(html).toContain("Next up");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain(">npm test</code>");
    expect(html).toContain("const ok = true;");
  });

  it("renders styled mentions inside ordered list items", () => {
    const mentions = [
      mentionTargetFromColorId("amber-otter", "terracotta"),
      mentionTargetFromColorId("fox", "emerald"),
    ];
    const sample = "1. Ask @amber-otter to review\n2. Loop in fox";
    const html = renderToStaticMarkup(
      React.createElement(SimpleMarkdown, { content: sample, mentions })
    );
    expect(html).toContain("<ol");
    expect(html).toContain('class="mention-chip"');
    expect(html).toContain(">@amber-otter</span>");
    expect(html).toContain(">fox</span>");
  });
});
