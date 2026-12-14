import { cppLanguage } from "@codemirror/lang-cpp";
import { pythonLanguage } from "@codemirror/lang-python";
import { SQLite } from "@codemirror/lang-sql";
import { syntaxHighlighting } from "@codemirror/language";
import type { LRLanguage } from "@codemirror/language";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import type { ReactNode } from "react";

/**
 * Syntax colours come from `tok-*` classes styled in app.css, so code looks the same in the
 * editor and in lesson code blocks and follows the light/dark theme.
 */
export const editorHighlighting = syntaxHighlighting(classHighlighter);

function parserFor(lang: string): LRLanguage | null {
  switch (lang.toLowerCase()) {
    case "python":
    case "py":
      return pythonLanguage;
    case "sql":
      return SQLite.language;
    case "c":
    case "cpp":
    case "c++":
      return cppLanguage;
    default:
      return null;
  }
}

/** Code as highlighted spans, or plain text for languages without a parser. Never HTML. */
export function highlight(code: string, lang: string): ReactNode[] {
  const language = parserFor(lang);
  if (!language) return [code];
  const nodes: ReactNode[] = [];
  let key = 0;
  highlightCode(
    code,
    language.parser.parse(code),
    classHighlighter,
    (text, classes) => {
      nodes.push(
        classes ? (
          <span key={key++} className={classes}>
            {text}
          </span>
        ) : (
          text
        ),
      );
    },
    () => nodes.push("\n"),
  );
  return nodes;
}
