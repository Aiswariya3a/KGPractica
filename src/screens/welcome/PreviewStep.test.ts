import { describe, expect, it } from "vitest";
import { repoTitle } from "./PreviewStep";

describe("repoTitle", () => {
  it("turns a repository name into a readable heading", () => {
    expect(repoTitle("flask-from-zero-course")).toBe("Flask from zero");
    expect(repoTitle("python_basics")).toBe("Python basics");
    expect(repoTitle("course")).toBe("Course");
  });
});
