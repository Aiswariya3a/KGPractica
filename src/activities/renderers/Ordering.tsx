import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { InlineMarkdown } from "../../markdown/InlineMarkdown";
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

interface Drag {
  pointer: number;
  from: number;
  x: number;
  y: number;
  active: boolean;
}

/** Internal pointer reordering avoids native data transfers, including in locked checkpoints. */
function Ordering({ data, idPrefix, disabled, feedback, onChange }: RendererProps<OrderingData>) {
  const [order, setOrder] = useState<Item[]>(data.items);
  const [announcement, setAnnouncement] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ from: number; to: number | null } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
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

  function move(from: number, to: number) {
    const item = order[from];
    if (disabled || !item || to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, item);
    setOrder(next);
    onChange({ kind: "order", order: next.map((i) => i.id) });
    setAnnouncement(
      `${plain(item.text, data.code)} moved to position ${String(to + 1)} of ${String(order.length)}.`,
    );
    focusAfterMove.current = `${idPrefix}-${item.id}-handle`;
  }

  function targetAt(x: number, y: number): number | null {
    if (!list.current) return null;
    const bounds = list.current.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
    // Choose the row under the pointer, including gaps between rows.
    let nearest = null;
    let distance = Infinity;
    for (const [i, row] of Array.from(list.current.children).entries()) {
      const rect = row.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom) return i;
      const d = Math.min(Math.abs(y - rect.top), Math.abs(y - rect.bottom));
      if (d < distance) {
        distance = d;
        nearest = i;
      }
    }
    return nearest;
  }

  function start(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (disabled || e.button !== 0 || !e.isPrimary || drag.current) return;
    suppressClick.current = false;
    drag.current = { pointer: e.pointerId, from, x: e.clientX, y: e.clientY, active: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function update(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId || disabled) return;
    if (!d.active && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.active = true;
    setPicked(null);
    setPreview({ from: d.from, to: targetAt(e.clientX, e.clientY) });
  }

  function finish(e: PointerEvent<HTMLButtonElement>, cancel = false) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setPreview(null);
    if (d.active) {
      suppressClick.current = true;
      const target = targetAt(e.clientX, e.clientY);
      if (!cancel && target !== null) move(d.from, target);
    }
  }

  function pick(index: number) {
    const item = order[index];
    if (disabled || !item) return;
    if (picked === item.id) {
      setPicked(null);
      setAnnouncement("Selection cancelled.");
    } else if (picked) {
      move(
        order.findIndex((i) => i.id === picked),
        index,
      );
      setPicked(null);
    } else {
      setPicked(item.id);
      setAnnouncement(`${plain(item.text, data.code)} selected. Choose its new position.`);
    }
  }

  function keyboard(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (disabled) return;
    if (e.key === "Escape") {
      setPicked(null);
      if (drag.current?.active) suppressClick.current = true;
      drag.current = null;
      setPreview(null);
      setAnnouncement("Selection cancelled.");
      return;
    }
    const target =
      e.key === "ArrowUp"
        ? index - 1
        : e.key === "ArrowDown"
          ? index + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? order.length - 1
              : null;
    if (target === null) return;
    e.preventDefault();
    setPicked(null);
    move(index, target);
  }

  return (
    <>
      <p id={`${idPrefix}-order-help`} className="order-help">
        {disabled
          ? "Your answer order"
          : picked && !preview
            ? "Choose another handle to place the selected item."
            : "Drag the handles to reorder, or select two handles."}
      </p>
      <ol ref={list} className="ordering" aria-describedby={`${idPrefix}-order-help`}>
        {order.map((item, i) => {
          const activePreview = !disabled ? preview : null;
          const selected = !disabled && picked === item.id;
          const source = activePreview?.from === i;
          const target = activePreview?.to === i && activePreview.from !== i;
          return (
            <li
              key={item.id}
              className={[
                selected || source ? "order-picked" : "",
                target ? (activePreview.from < i ? "order-drop-after" : "order-drop-before") : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <button
                type="button"
                className="order-handle"
                id={`${idPrefix}-${item.id}-handle`}
                disabled={disabled}
                aria-label={`Reorder: ${plain(item.text, data.code)}, position ${String(i + 1)} of ${String(order.length)}`}
                aria-pressed={selected || source}
                aria-describedby={`${idPrefix}-order-keyboard`}
                onPointerDown={(e) => start(e, i)}
                onPointerMove={update}
                onPointerUp={(e) => finish(e)}
                onPointerCancel={(e) => finish(e, true)}
                onLostPointerCapture={(e) => finish(e, true)}
                onKeyDown={(e) => keyboard(e, i)}
                onClick={(e) => {
                  if (suppressClick.current && e.detail !== 0) {
                    suppressClick.current = false;
                  } else {
                    pick(i);
                  }
                }}
              >
                <svg
                  width="18"
                  height="22"
                  viewBox="0 0 18 22"
                  aria-hidden="true"
                  focusable="false"
                  fill="currentColor"
                >
                  {[5, 11, 17].map((y) => (
                    <g key={y}>
                      <circle cx="6" cy={y} r="1.7" />
                      <circle cx="12" cy={y} r="1.7" />
                    </g>
                  ))}
                </svg>
              </button>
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
            </li>
          );
        })}
      </ol>
      <p id={`${idPrefix}-order-keyboard`} className="visually-hidden">
        Use Up and Down to move an item, Home or End to move it to either end, or Space or Enter to
        select an item and another handle to place it. Escape cancels.
      </p>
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
