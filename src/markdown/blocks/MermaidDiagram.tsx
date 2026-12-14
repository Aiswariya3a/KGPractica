import DOMPurify from "dompurify";
import { useEffect, useId, useState } from "react";
import { useDarkTheme } from "../../app/useDarkTheme";

export const MERMAID_MAX_CHARS = 10_000;
export const MERMAID_MAX_NODES = 200;

/**
 * Mermaid drops a raw `<` or `>` from label text (it treats them as markup), so a label like
 * `"marks >= 90?"` rendered as `marks = 90?`. Inside double-quoted labels only, they are
 * rewritten to Mermaid's own entity codes; arrows such as `-->` are outside quotes and untouched.
 */
export function escapeLabelBrackets(source: string): string {
  return source.replace(/"[^"\n]*"/g, (label) => label.replace(/</g, "#lt;").replace(/>/g, "#gt;"));
}

/** Diagram colours matching the app's light and dark themes (tokens.css). */
function themeVariables(dark: boolean): Record<string, string> {
  return dark
    ? {
        primaryColor: "#1b2330",
        primaryBorderColor: "#7fb0ff",
        primaryTextColor: "#e7ebf1",
        secondaryColor: "#151b24",
        tertiaryColor: "#151b24",
        lineColor: "#a4aebc",
        textColor: "#e7ebf1",
        edgeLabelBackground: "#151b24",
        background: "#151b24",
        fontFamily: "Segoe UI, system-ui, sans-serif",
      }
    : {
        primaryColor: "#e8effd",
        primaryBorderColor: "#2563eb",
        primaryTextColor: "#1b2430",
        secondaryColor: "#f8fafc",
        tertiaryColor: "#ffffff",
        lineColor: "#556070",
        textColor: "#1b2430",
        edgeLabelBackground: "#ffffff",
        background: "#ffffff",
        fontFamily: "Segoe UI, system-ui, sans-serif",
      };
}

type State =
  { status: "loading" } | { status: "ready"; svg: string } | { status: "error"; message: string };

/**
 * Mermaid with scripting disabled (ADR-0001): strict security level, no HTML labels, and the
 * SVG output sanitized before insertion. Exact limits are enforced here; Rust validation uses
 * an estimate.
 */
export function MermaidDiagram({ source }: { source: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [state, setState] = useState<State>({ status: "loading" });
  const dark = useDarkTheme();

  useEffect(() => {
    let active = true;
    async function render() {
      if (source.length > MERMAID_MAX_CHARS) throw new Error("The diagram is larger than allowed.");
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        themeVariables: themeVariables(dark),
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        maxTextSize: MERMAID_MAX_CHARS,
      });
      const { svg } = await mermaid.render(id, escapeLabelBrackets(source));
      const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } });
      const nodes = new DOMParser()
        .parseFromString(clean, "image/svg+xml")
        .querySelectorAll("g.node").length;
      if (nodes > MERMAID_MAX_NODES) throw new Error("The diagram has more nodes than allowed.");
      return clean;
    }
    render().then(
      (svg) => active && setState({ status: "ready", svg }),
      (e: unknown) =>
        active &&
        setState({
          status: "error",
          message: e instanceof Error ? e.message : "The diagram is not valid.",
        }),
    );
    return () => {
      active = false;
    };
  }, [id, source, dark]);

  if (state.status === "loading")
    return (
      <p role="status" className="muted">
        Drawing diagram…
      </p>
    );
  if (state.status === "error") {
    return (
      <div className="unsupported" role="note" aria-label="Diagram unavailable">
        <strong>
          <span aria-hidden="true">⚠ </span>This diagram could not be drawn. The text below
          describes it.
        </strong>
        <p className="muted">{state.message}</p>
      </div>
    );
  }
  return (
    <figure
      className="diagram"
      role="img"
      aria-label="Diagram. A text description follows."
      // Sanitized by DOMPurify with the SVG profile above.
      dangerouslySetInnerHTML={{ __html: state.svg }}
    />
  );
}
