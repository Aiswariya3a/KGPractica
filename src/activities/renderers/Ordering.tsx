import { useEffect, useRef, useState } from "react";
import { InlineMarkdown } from "../../markdown/InlineMarkdown";
import { Button } from "../../ui/components/Button";
import { common, items, optStr } from "../guards";
import type { Common, Item } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { feedbackFor, Mark } from "./shared";

interface OrderingData extends Common {
  items: Item[];
  /** The items are lines of code: shown exactly, indentation included. */
  code: boolean;
}

function parse(data: unknown): OrderingData | null {
  const c = common(data);
  const list = c && items(c.raw, "items");
  if (!c || !list) return null;
  // `language` marks lines of code; lines that start with spaces are code too, because Markdown
  // would drop the indentation that Python needs.
  const code = optStr(c.raw, "language") !== undefined || list.some((i) => /^[ \t]/.test(i.text));
  return { ...c, items: list, code };
}

function plain(text: string, code: boolean): string {
  if (!code) return text.replace(/[`*_~]/g, "");
  const indent = text.length - text.trimStart().length;
  return indent > 0 ? `${text.trim()} (indented ${String(indent)} spaces)` : text.trim();
}

/** Move up / move down buttons, with each move announced (no drag required). */
function Ordering({ data, idPrefix, disabled, feedback, onChange }: RendererProps<OrderingData>) {
  const [order, setOrder] = useState<Item[]>(data.items);
  const [announcement, setAnnouncement] = useState("");
  const focusAfterMove = useRef<string | null>(null);

  useEffect(() => {
    // The shown order is already a valid answer.
    onChange({ kind: "order", order: data.items.map((i) => i.id) });
  }, [data.items, onChange]);

  useEffect(() => {
    if (focusAfterMove.current) {
      document.getElementById(focusAfterMove.current)?.focus();
      focusAfterMove.current = null;
    }
  });

  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    const item = order[index];
    if (!item || target < 0 || target >= order.length) return;
    const next = [...order];
    next.splice(index, 1);
    next.splice(target, 0, item);
    setOrder(next);
    onChange({ kind: "order", order: next.map((i) => i.id) });
    setAnnouncement(
      `${plain(item.text, data.code)} moved to position ${String(target + 1)} of ${String(order.length)}.`,
    );
    const atEdge = target === 0 || target === order.length - 1;
    const button = atEdge ? (delta === -1 ? "down" : "up") : delta === -1 ? "up" : "down";
    focusAfterMove.current = `${idPrefix}-${item.id}-${button}`;
  }

  return (
    <>
      <ol className="ordering">
        {order.map((item, i) => (
          <li key={item.id}>
            <span className="order-pos" aria-hidden="true">
              {i + 1}
            </span>
            <span className="order-text">
              {data.code ? (
                <code className="order-code">{item.text}</code>
              ) : (
                <InlineMarkdown>{item.text}</InlineMarkdown>
              )}
            </span>
            <Mark correct={feedbackFor(feedback, item.id)} />
            <span className="btn-row">
              <Button
                id={`${idPrefix}-${item.id}-up`}
                variant="ghost"
                disabled={disabled || i === 0}
                aria-label={`Move up: ${plain(item.text, data.code)}`}
                onClick={() => move(i, -1)}
              >
                ↑
              </Button>
              <Button
                id={`${idPrefix}-${item.id}-down`}
                variant="ghost"
                disabled={disabled || i === order.length - 1}
                aria-label={`Move down: ${plain(item.text, data.code)}`}
                onClick={() => move(i, 1)}
              >
                ↓
              </Button>
            </span>
          </li>
        ))}
      </ol>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}

export const ordering = defineRenderer({
  type: "ordering",
  version: 1,
  parse,
  Component: Ordering,
});
