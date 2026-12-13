import { TraceLauncher } from "../../viz/python/TraceLauncher";
import { MermaidDiagram } from "./MermaidDiagram";

/** Fenced code. Examples are never executed (CONTENT_SPECIFICATION §6). */
export function CodeBlock({ lang, meta, source }: { lang: string; meta: string; source: string }) {
  if (lang === "mermaid") return <MermaidDiagram source={source} />;
  const trace = meta.split(/\s+/).includes("trace") && (lang === "python" || lang === "sql");
  return (
    <figure className="code-block">
      {lang && (
        <figcaption className="code-lang">{lang === "c" ? "C" : lang.toUpperCase()}</figcaption>
      )}
      {/* Long lines scroll; the region must be keyboard-focusable (WCAG 2.1.1). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0}>
        <code className={lang ? `language-${lang}` : undefined}>{source}</code>
      </pre>
      {trace && lang === "python" && <TraceLauncher code={source} />}
      {trace && lang === "sql" && (
        <p className="muted code-note">
          The SQL step-by-step view arrives in the next update of the app.
        </p>
      )}
    </figure>
  );
}
