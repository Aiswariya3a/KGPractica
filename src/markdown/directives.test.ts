import remarkDirective from "remark-directive";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import { slugger, tableOfContents } from "./directives";

describe("table of contents", () => {
  it("uses unique slugs for level 2 and 3 headings", () => {
    const tree = unified()
      .use(remarkParse)
      .use(remarkDirective)
      .parse("# Title\n\n## Concept\n\n### Detail\n\n## Concept\n\n## Über café!\n\n#### Deep");
    expect(tableOfContents(tree)).toEqual([
      { id: "concept", text: "Concept", depth: 2 },
      { id: "detail", text: "Detail", depth: 3 },
      { id: "concept-1", text: "Concept", depth: 2 },
      { id: "über-café", text: "Über café!", depth: 2 },
    ]);
  });

  it("falls back for headings without letters", () => {
    const slug = slugger();
    expect(slug("!!!")).toBe("section");
    expect(slug("???")).toBe("section-1");
  });
});
