import type { PyodideAPI } from "pyodide";
import type { RunRequest, RunResult } from "../protocol";
import { TRACE_LIMITS, TRACER } from "./tracer";

type Sink = (stream: "stdout" | "stderr", text: string) => void;
type EngineResult = Pick<RunResult, "exit_code" | "check_passed" | "check_message">;

/** Runs learner code in a fresh namespace; the harness frame is hidden from tracebacks. */
const HARNESS = String.raw`
import os, sys, traceback

def _kg_print_error(e):
    tb = e.__traceback__.tb_next if e.__traceback__ is not None else None
    traceback.print_exception(type(e), e, tb)

_KG_RUNS = "/home/pyodide/run-"

def _kg_run(source, check, files, workdir, filename):
    os.makedirs(workdir, exist_ok=True)
    os.chdir(workdir)
    for name, text in files.items():
        # Files stay inside the run folder; nested folders (templates/) are created.
        if name.startswith("/") or ".." in name.split("/"):
            continue
        folder = os.path.dirname(name)
        if folder:
            os.makedirs(folder, exist_ok=True)
        with open(name, "w", encoding="utf-8") as f:
            f.write(text)
    # Project files import each other (ADR-0022): this run's folder is first on the path, and
    # modules loaded from earlier runs are forgotten so every run sees the current code.
    sys.path[:] = [p for p in sys.path if not p.startswith(_KG_RUNS)]
    sys.path.insert(0, workdir)
    for mod_name, mod in list(sys.modules.items()):
        if (getattr(mod, "__file__", None) or "").startswith(_KG_RUNS):
            del sys.modules[mod_name]
    ns = {"__name__": "__main__", "__file__": os.path.join(workdir, filename)}
    exit_code = 0
    try:
        exec(compile(source, filename, "exec"), ns)
    except SystemExit as e:
        if e.code is None:
            exit_code = 0
        elif isinstance(e.code, int):
            exit_code = e.code & 0xFF
        else:
            print(e.code, file=sys.stderr)
            exit_code = 1
    except BaseException as e:
        _kg_print_error(e)
        exit_code = 1
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
    check_passed = None
    check_message = None
    if check is not None:
        try:
            exec(compile(check, "check.py", "exec"), ns)
            check_passed = True
        except BaseException as e:
            check_passed = False
            check_message = "".join(traceback.format_exception_only(type(e), e)).strip()
    return [exit_code, check_passed, check_message]

# Course code gets no route to JavaScript or the network from Python.
for _name in ("js", "pyodide_js", "pyodide.http", "micropip"):
    sys.modules[_name] = None
del _name
`;

export interface PythonEngine {
  /** `readLine` makes standard input interactive: it returns a line, or `null` for end-of-file. */
  run(request: RunRequest, sink: Sink, readLine?: () => string | null): EngineResult;
  /** A step-by-step trace for viz:python-trace@1, as parsed JSON (validated by the caller). */
  trace(source: string, stdin: string): unknown;
  version: string;
}

/** Wraps a loaded Pyodide. One run at a time; each run gets a new namespace and directory. */
export function createPythonEngine(pyodide: PyodideAPI): PythonEngine {
  pyodide.runPython(HARNESS);
  pyodide.runPython(TRACER);
  const traceFn = pyodide.globals.get("_kg_trace") as (...args: unknown[]) => string;
  const run = pyodide.globals.get("_kg_run") as (...args: unknown[]) => {
    toJs(): unknown[];
    destroy(): void;
  };
  let counter = 0;

  function writer(stream: "stdout" | "stderr", sink: Sink) {
    const decoder = new TextDecoder();
    return {
      write(buffer: Uint8Array): number {
        sink(stream, decoder.decode(buffer, { stream: true }));
        return buffer.length;
      },
    };
  }

  return {
    version: pyodide.version,
    trace(source, stdin) {
      const { steps, objects, items, chars } = TRACE_LIMITS;
      return JSON.parse(traceFn(source, stdin, steps, objects, items, chars)) as unknown;
    },
    run(request, sink, readLine) {
      counter += 1;
      let stdinUsed = false;
      pyodide.setStdin({
        stdin: () => {
          if (readLine) return readLine();
          if (stdinUsed || request.stdin === "") return null;
          stdinUsed = true;
          return request.stdin;
        },
      });
      pyodide.setStdout(writer("stdout", sink));
      pyodide.setStderr(writer("stderr", sink));
      const files = pyodide.toPy(request.files ?? {});
      try {
        const proxy = run(
          request.source,
          // `undefined` becomes Python None; JS `null` would become `jsnull`.
          request.check,
          files,
          `/home/pyodide/run-${String(counter)}`,
          request.entry ?? "main.py",
        );
        const [exitCode, checkPassed, checkMessage] = proxy.toJs();
        proxy.destroy();
        const result: EngineResult = {
          exit_code: typeof exitCode === "number" ? exitCode : 1,
          check_passed: typeof checkPassed === "boolean" ? checkPassed : null,
        };
        if (typeof checkMessage === "string") result.check_message = checkMessage;
        return result;
      } finally {
        files.destroy();
      }
    },
  };
}
