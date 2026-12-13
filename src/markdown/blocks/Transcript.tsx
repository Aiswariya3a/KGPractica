import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import Markdown from "react-markdown";
import { getTextAsset } from "../../ipc/commands";
import { useLessonContext } from "../context";

/** A transcript, loaded when expanded. Rendered as plain Markdown: no directives, inert links. */
export function Transcript({ path, open = false }: { path: string; open?: boolean }) {
  const { contentId } = useLessonContext();
  const [expanded, setExpanded] = useState(open);
  const text = useQuery({
    queryKey: ["text-asset", contentId, path],
    queryFn: () => getTextAsset(contentId, path),
    enabled: expanded,
  });
  return (
    <details className="transcript" open={open} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>Transcript</summary>
      {text.isPending && expanded && <p role="status">Loading transcript…</p>}
      {text.isError && <p role="alert">The transcript could not be loaded.</p>}
      {text.data !== undefined && (
        <div className="transcript-body">
          <Markdown
            skipHtml
            components={{ a: ({ children }) => <span>{children}</span>, img: () => null }}
          >
            {text.data}
          </Markdown>
        </div>
      )}
    </details>
  );
}
