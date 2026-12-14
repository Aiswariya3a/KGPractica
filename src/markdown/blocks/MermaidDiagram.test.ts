import { describe, expect, it } from "vitest";
import { escapeLabelBrackets } from "./MermaidDiagram";

describe("escapeLabelBrackets", () => {
  it("keeps comparison signs inside quoted labels", () => {
    expect(escapeLabelBrackets('A{"marks >= 90?"} --> B["x < 3"]')).toBe(
      'A{"marks #gt;= 90?"} --> B["x #lt; 3"]',
    );
  });

  it("leaves arrows and unquoted text alone", () => {
    const source = "graph TD\n  A[Start] -->|Yes| B{Check}\n  B --> C";
    expect(escapeLabelBrackets(source)).toBe(source);
  });

  it("does not join quotes across lines", () => {
    const source = 'A["one"] --> B\nC["x > 1"]';
    expect(escapeLabelBrackets(source)).toBe('A["one"] --> B\nC["x #gt; 1"]');
  });
});
