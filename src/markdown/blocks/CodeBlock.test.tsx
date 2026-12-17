import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProctoredContext } from "../proctored";
import { CodeBlock } from "./CodeBlock";

describe("code in a proctored checkpoint (ADR-0030)", () => {
  it("shows the code only: no Try it, Copy or step-through trace", () => {
    render(
      <ProctoredContext.Provider value={true}>
        <CodeBlock lang="python" meta="" source="print(1)" />
        <CodeBlock lang="python" meta="trace" source="print(2)" />
        <CodeBlock lang="sql" meta="trace" source="SELECT 1;" />
      </ProctoredContext.Provider>,
    );
    const code = (text: string) =>
      screen.getByText((_, el) => el?.tagName === "CODE" && el.textContent === text);
    expect(code("print(1)")).toBeInTheDocument();
    expect(code("print(2)")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps Try it and Copy everywhere else", () => {
    render(<CodeBlock lang="python" meta="" source="print(1)" />);
    expect(screen.getByRole("button", { name: "Try it" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });
});
