/**
 * Live Python tracing for `viz:python-trace@1` (ADR-0016). Runs in the Pyodide worker under the
 * same sandbox and time limit as any program; the trace is returned as one JSON document.
 */

export const TRACE_LIMITS = { steps: 1000, objects: 200, items: 50, chars: 200 } as const;

export const TRACER = String.raw`
import io, json, sys, types

class _KgStop(BaseException):
    pass

def _kg_trace(source, stdin_text, max_steps, max_objects, max_items, max_chars):
    steps = []
    ids = {}
    keep = []
    truncated = {"steps": False, "objects": False}
    out = io.StringIO()
    result = {"version": 1, "steps": steps, "stdout": "", "truncated": truncated}
    try:
        code = compile(source, "main.py", "exec")
    except SyntaxError as e:
        result["error"] = f"SyntaxError: {e.msg}"
        result["error_line"] = e.lineno
        return json.dumps(result)

    program_globals = {"__name__": "__main__"}

    def small_id(obj):
        key = id(obj)
        if key not in ids:
            ids[key] = len(ids) + 1
            keep.append(obj)  # keep it alive so id() is not reused
        return ids[key]

    def short(text):
        return text if len(text) <= max_chars else text[:max_chars] + "…"

    def encode(v, heap):
        if v is None or isinstance(v, bool):
            return {"t": "p", "k": type(v).__name__, "v": v}
        if isinstance(v, int):
            return {"t": "p", "k": "int", "v": v if abs(v) < 2**53 else short(repr(v))}
        if isinstance(v, float):
            return {"t": "p", "k": "float", "v": v if v == v and abs(v) != float("inf") else repr(v)}
        if isinstance(v, str):
            return {"t": "p", "k": "str", "v": short(v)}
        ref = small_id(v)
        if ref not in heap:
            if len(heap) >= max_objects:
                truncated["objects"] = True
                return {"t": "r", "id": ref}
            heap[ref] = {"kind": "pending"}  # placeholder for cycles
            heap[ref] = describe(v, heap)
        return {"t": "r", "id": ref}

    def describe(v, heap):
        if isinstance(v, (list, tuple)):
            return {"kind": "list" if isinstance(v, list) else "tuple",
                    "items": [encode(x, heap) for x in list(v)[:max_items]],
                    "more": max(0, len(v) - max_items)}
        if isinstance(v, (set, frozenset)):
            items = sorted(list(v), key=repr)[:max_items]
            return {"kind": "set", "items": [encode(x, heap) for x in items], "more": max(0, len(v) - max_items)}
        if isinstance(v, dict):
            pairs = list(v.items())[:max_items]
            return {"kind": "dict", "entries": [[encode(k, heap), encode(x, heap)] for k, x in pairs],
                    "more": max(0, len(v) - max_items)}
        if isinstance(v, types.FunctionType):
            return {"kind": "function", "name": v.__name__,
                    "params": list(v.__code__.co_varnames[:v.__code__.co_argcount])}
        if isinstance(v, type):
            return {"kind": "class", "name": v.__name__}
        attrs = getattr(v, "__dict__", None)
        if isinstance(attrs, dict):
            return {"kind": "object", "type": type(v).__name__,
                    "attrs": [[k, encode(x, heap)] for k, x in list(attrs.items())[:max_items] if not k.startswith("__")]}
        try:
            text = repr(v)
        except Exception:
            text = "<unprintable>"
        return {"kind": "other", "type": type(v).__name__, "repr": short(text)}

    def visible(name, value):
        return not name.startswith("__") and not isinstance(value, types.ModuleType)

    def snapshot(frame, event, arg):
        heap = {}
        chain = []
        f = frame
        while f is not None:
            if f.f_code.co_filename == "main.py":
                chain.append(f)
            f = f.f_back
        chain.reverse()
        stack = []
        for fr in chain:
            is_module = fr.f_code.co_name == "<module>"
            names = fr.f_globals if is_module else fr.f_locals
            stack.append({
                "id": small_id(fr),
                "name": "Global frame" if is_module else fr.f_code.co_name,
                "locals": [[k, encode(v, heap)] for k, v in list(names.items()) if visible(k, v)],
            })
        step = {"line": frame.f_lineno, "event": event, "stack": stack, "heap": heap, "stdout": len(out.getvalue())}
        if event == "return":
            step["returned"] = encode(arg, heap)
        if event == "exception":
            step["exception"] = f"{arg[0].__name__}: {arg[1]}"
        return step

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != "main.py":
            return None
        if len(steps) >= max_steps:
            truncated["steps"] = True
            sys.settrace(None)
            raise _KgStop()
        steps.append(snapshot(frame, event, arg))
        return tracer

    saved = sys.stdout, sys.stdin
    sys.stdout, sys.stdin = out, io.StringIO(stdin_text)
    sys.settrace(tracer)
    try:
        exec(code, program_globals)
    except _KgStop:
        pass
    except SystemExit:
        pass
    except BaseException as e:
        line = None
        tb = e.__traceback__
        while tb is not None:
            if tb.tb_frame.f_code.co_filename == "main.py":
                line = tb.tb_lineno
            tb = tb.tb_next
        result["error"] = f"{type(e).__name__}: {e}"
        result["error_line"] = line
    finally:
        sys.settrace(None)
        sys.stdout, sys.stdin = saved
    result["stdout"] = out.getvalue()
    return json.dumps(result)
`;
