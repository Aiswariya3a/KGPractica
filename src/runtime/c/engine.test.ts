// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { compileC, runProgram } from "./engine";
import type { RunClang } from "./engine";

function collect() {
  const out = { stdout: "", stderr: "" };
  return { out, sink: (stream: "stdout" | "stderr", text: string) => (out[stream] += text) };
}

// The real compiler from @yowasp/clang (in the app its data comes from the signed runtime pack).
describe("C engine (real Clang in WebAssembly)", () => {
  let runClang: RunClang;
  beforeAll(async () => {
    const clang = (await import("@yowasp/clang")) as unknown as { runClang: RunClang };
    runClang = clang.runClang;
  });

  it("compiles and runs a program with input, arguments and files", async () => {
    const source = `#include <stdio.h>
#include <stdlib.h>
int main(int argc, char **argv) {
  int a, b;
  if (scanf("%d %d", &a, &b) != 2) return 2;
  FILE *f = fopen("data.txt", "r");
  char word[32] = "";
  if (f) { fscanf(f, "%31s", word); fclose(f); }
  printf("%d %s %s\\n", a + b, argc > 1 ? argv[1] : "-", word);
  fprintf(stderr, "done\\n");
  return a > 100 ? 3 : 0;
}`;
    const compiled = await compileC(runClang, source);
    expect(compiled.diagnostics).toBe("");
    expect(compiled.module).not.toBeNull();
    if (!compiled.module) return;
    const { out, sink } = collect();
    const r = await runProgram(
      compiled.module,
      { source, stdin: "2 3\n", args: ["hi"], files: { "data.txt": "file-word" } },
      sink,
    );
    expect(r.exit_code).toBe(0);
    expect(out.stdout).toBe("5 hi file-word\n");
    expect(out.stderr).toBe("done\n");
    const big = collect();
    expect(
      (await runProgram(compiled.module, { source, stdin: "200 1" }, big.sink)).exit_code,
    ).toBe(3);
    const none = collect();
    expect((await runProgram(compiled.module, { source, stdin: "" }, none.sink)).exit_code).toBe(2);
  }, 300_000);

  it("reads interactive input line by line", async () => {
    const source = `#include <stdio.h>
int main(void) { char name[64]; printf("Name? "); fflush(stdout); if (!fgets(name, sizeof name, stdin)) return 1; printf("Hi %s", name); return 0; }`;
    const compiled = await compileC(runClang, source);
    if (!compiled.module) throw new Error(compiled.diagnostics);
    const { out, sink } = collect();
    const seen: string[] = [];
    const r = await runProgram(compiled.module, { source, stdin: "" }, sink, () => {
      seen.push(out.stdout);
      return "Ada\n";
    });
    expect(r.exit_code).toBe(0);
    expect(seen[0]).toBe("Name? ");
    expect(out.stdout).toBe("Name? Hi Ada\n");
  }, 300_000);

  it("reports compile errors with the line, and crashes plainly", async () => {
    const broken = await compileC(runClang, "int main(void) {\n  return x;\n}\n");
    expect(broken.module).toBeNull();
    expect(broken.diagnostics).toMatch(/main\.c:2:\d+: error: use of undeclared identifier 'x'/);

    const crash = await compileC(runClang, "#include <stdlib.h>\nint main(void) { abort(); }\n");
    if (!crash.module) throw new Error(crash.diagnostics);
    const { out, sink } = collect();
    const r = await runProgram(crash.module, { source: "", stdin: "" }, sink);
    expect(r.exit_code).toBe(134);
    expect(out.stderr).toMatch(/crashed/);
  }, 300_000);
});
