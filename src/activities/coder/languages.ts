import type { EditorLanguage } from "./CodeEditor";

/** The editor language for a project file, from its extension. */
export function languageForPath(path: string): EditorLanguage {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "py") return "python";
  if (ext === "c" || ext === "h") return "c";
  if (ext === "sql") return "sql";
  if (ext === "html" || ext === "htm" || ext === "jinja" || ext === "j2") return "html";
  if (ext === "css") return "css";
  return "text";
}
