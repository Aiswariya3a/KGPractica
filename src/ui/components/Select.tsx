import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { CheckIcon, ChevronDownIcon } from "../icons";

export interface SelectOption<V extends string> {
  value: V;
  label: string;
}

/**
 * A dropdown that looks the same on every platform: a button showing the choice and a styled
 * list. ARIA select-only combobox: focus stays on the button; arrows, Home, End, Enter, Space,
 * Escape, Tab and type-ahead work as in a native select. Name it with a wrapping or `htmlFor`
 * `<label>`, or with `label` (`aria-label`).
 */
export function Select<V extends string>({
  value,
  options,
  onChange,
  id,
  label,
  disabled = false,
  className,
}: {
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  id?: string;
  /** Accessible name when no visible `<label>` points at the select. */
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const auto = useId();
  const buttonId = id ?? `${auto}-select`;
  const listId = `${auto}-list`;
  const [open, setOpen] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const [active, setActive] = useState(selectedIndex);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = list.current?.children[active] as HTMLElement | undefined;
    item?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    setActive(selectedIndex);
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    setOpen(false);
    if (option && option.value !== value) onChange(option.value);
  };

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1;
    const move = (to: number) => {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      }
      setActive(Math.max(0, Math.min(last, to)));
    };
    switch (e.key) {
      case "ArrowDown":
        if (!open) {
          e.preventDefault();
          show();
        } else move(active + 1);
        return;
      case "ArrowUp":
        if (!open) {
          e.preventDefault();
          show();
        } else move(active - 1);
        return;
      case "Home":
        move(0);
        return;
      case "End":
        move(last);
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        if (open) choose(active);
        else show();
        return;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        return;
      case "Tab":
        setOpen(false);
        return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type-ahead: jump to the next option starting with what was typed.
      const now = Date.now();
      const t = typed.current;
      t.text = now - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
      t.at = now;
      const start = open ? active : selectedIndex;
      const order = [...options.keys()].map((i) => (start + 1 + i) % options.length);
      const hit = order.find((i) => options[i]?.label.toLowerCase().startsWith(t.text));
      if (hit !== undefined) {
        if (open) setActive(hit);
        else choose(hit);
      }
    }
  }

  return (
    <div className={["select", className].filter(Boolean).join(" ")} ref={root}>
      <button
        type="button"
        id={buttonId}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${String(active)}` : undefined}
        aria-label={label}
        disabled={disabled}
        className="select-button"
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="select-value">{current?.label ?? ""}</span>
        <ChevronDownIcon />
      </button>
      {open && (
        <ul
          className="select-list"
          role="listbox"
          id={listId}
          ref={list}
          tabIndex={-1}
          aria-label={label}
          aria-labelledby={label ? undefined : buttonId}
        >
          {options.map((o, i) => (
            // Keys are handled on the combobox button, which keeps focus (ARIA select-only combobox).
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <li
              key={o.value}
              id={`${listId}-${String(i)}`}
              role="option"
              aria-selected={o.value === value}
              className={i === active ? "select-option is-active" : "select-option"}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                // Inside a wrapping <label>, a click would also activate the button and reopen.
                e.preventDefault();
                choose(i);
              }}
            >
              <span>{o.label}</span>
              {o.value === value && <CheckIcon />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
