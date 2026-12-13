import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { SQLite, sql } from "@codemirror/lang-sql";
import { EditorState, Prec } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export type CodeLanguage = "python" | "sql" | "c";

export interface CodeEditorHandle {
  /** Replaces the whole document (reset to starter code). */
  setCode(code: string): void;
  /** Moves the cursor to a 1-based line and focuses the editor. */
  goToLine(line: number): void;
}

export interface CodeEditorProps {
  initialCode: string;
  language: CodeLanguage;
  label: string;
  describedBy?: string;
  readOnly?: boolean;
  onChange: (code: string) => void;
  onRun: () => void;
  onRunTests: () => void;
}

function language(lang: CodeLanguage): Extension {
  if (lang === "python") return python();
  if (lang === "sql") return sql({ dialect: SQLite });
  return cpp();
}

const theme = EditorView.theme(
  {
    "&": {
      backgroundColor: "#060b16",
      color: "var(--color-text)",
      fontSize: "0.95rem",
      minHeight: "14rem",
    },
    ".cm-content": { fontFamily: "var(--font-mono)", caretColor: "var(--color-text)" },
    ".cm-gutters": { backgroundColor: "#060b16", color: "var(--color-text-muted)", border: "none" },
    "&.cm-focused": { outline: "2px solid var(--color-focus, #7dd3fc)", outlineOffset: "2px" },
    ".cm-activeLine": { backgroundColor: "rgb(255 255 255 / 0.04)" },
  },
  { dark: true },
);

/**
 * CodeMirror 6. Tab is not captured, so keyboard users can leave the editor (indent with
 * Ctrl+] / Ctrl+[); Escape also leaves it. Ctrl/Cmd+Enter runs, Ctrl/Cmd+Shift+Enter runs tests.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(
  function CodeEditor(props, ref) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const latest = useRef(props);
    latest.current = props;

    useEffect(() => {
      if (!host.current) return;
      const attributes: Record<string, string> = { "aria-label": props.label };
      if (props.describedBy) attributes["aria-describedby"] = props.describedBy;
      const editor = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: props.initialCode,
          extensions: [
            Prec.highest(
              keymap.of([
                { key: "Mod-Enter", run: () => (latest.current.onRun(), true) },
                { key: "Shift-Mod-Enter", run: () => (latest.current.onRunTests(), true) },
              ]),
            ),
            basicSetup,
            keymap.of([{ key: "Escape", run: (v) => (v.contentDOM.blur(), true) }]),
            language(props.language),
            theme,
            EditorState.readOnly.of(props.readOnly ?? false),
            EditorView.contentAttributes.of(attributes),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) latest.current.onChange(update.state.doc.toString());
            }),
          ],
        }),
      });
      view.current = editor;
      return () => {
        editor.destroy();
        view.current = null;
      };
      // The editor is created once; later prop changes go through the handle.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useImperativeHandle(ref, () => ({
      setCode(code) {
        const v = view.current;
        if (v) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: code } });
      },
      goToLine(line) {
        const v = view.current;
        if (!v) return;
        const target = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
        v.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
        v.focus();
      },
    }));

    return <div ref={host} className="code-editor" />;
  },
);
