import Markdown from "react-markdown";
import type { Components } from "react-markdown";

const INLINE: Components = {
  p: ({ children }) => <>{children}</>,
  a: ({ children }) => <span>{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
};

/**
 * Short Markdown (options, rubric criteria) rendered inline: emphasis and code only.
 * Raw HTML is skipped, links are plain text and images become their alt text.
 */
export function InlineMarkdown({ children }: { children: string }) {
  return (
    <Markdown
      skipHtml
      components={INLINE}
      allowedElements={["p", "em", "strong", "code", "a", "img", "del"]}
      unwrapDisallowed
    >
      {children}
    </Markdown>
  );
}
