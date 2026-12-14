import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { DISPLAY_KEY, applyDisplay } from "../../app/display";
import type { DisplaySettings } from "../../ipc/bindings/DisplaySettings";
import type { ThemePreference } from "../../ipc/bindings/ThemePreference";

const SCALES = [100, 125, 150, 200] as const;
const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Same as my computer" },
];

/** Settings → Display: theme, text size, motion and contrast, applied at once. */
export function DisplaySetting({
  load,
  save,
}: {
  load: () => Promise<DisplaySettings>;
  save: (s: DisplaySettings) => Promise<DisplaySettings>;
}) {
  const queryClient = useQueryClient();
  const current = useQuery({ queryKey: DISPLAY_KEY, queryFn: load });
  const [status, setStatus] = useState("");
  const id = useId();

  async function change(next: Partial<DisplaySettings>) {
    if (!current.data) return;
    const wanted = { ...current.data, ...next };
    setStatus("Saving…");
    try {
      const saved = await save(wanted);
      queryClient.setQueryData(DISPLAY_KEY, saved);
      applyDisplay(saved);
      setStatus("Saved.");
    } catch {
      setStatus("The setting could not be saved. Try again.");
    }
  }

  const d = current.data;
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Display</h2>
      <fieldset className="choices choices-inline" disabled={!d}>
        <legend>Theme</legend>
        {THEMES.map((t) => (
          <div key={t.value} className="choice">
            <input
              type="radio"
              id={`${id}-theme-${t.value}`}
              name={`${id}-theme`}
              checked={d?.theme === t.value}
              onChange={() => void change({ theme: t.value })}
            />
            <label htmlFor={`${id}-theme-${t.value}`}>{t.label}</label>
          </div>
        ))}
      </fieldset>
      <fieldset className="choices choices-inline" disabled={!d}>
        <legend>Text size</legend>
        {SCALES.map((scale) => (
          <div key={scale} className="choice">
            <input
              type="radio"
              id={`${id}-scale-${String(scale)}`}
              name={`${id}-scale`}
              checked={d?.text_scale === scale}
              onChange={() => void change({ text_scale: scale })}
            />
            <label htmlFor={`${id}-scale-${String(scale)}`}>
              {scale === 100 ? "Standard" : `${String(scale)}%`}
            </label>
          </div>
        ))}
      </fieldset>
      <div className="choice">
        <input
          type="checkbox"
          id={`${id}-motion`}
          disabled={!d}
          checked={d?.motion === "reduce"}
          onChange={(e) => void change({ motion: e.target.checked ? "reduce" : "system" })}
        />
        <label htmlFor={`${id}-motion`}>
          Reduce motion (animations wait for you, nothing moves on its own)
        </label>
      </div>
      <div className="choice">
        <input
          type="checkbox"
          id={`${id}-contrast`}
          disabled={!d}
          checked={d?.contrast === "more"}
          onChange={(e) => void change({ contrast: e.target.checked ? "more" : "system" })}
        />
        <label htmlFor={`${id}-contrast`}>High contrast</label>
      </div>
      <p className="muted">When these are off, KGPractica follows your system settings.</p>
      {current.isError && <p role="alert">The display settings could not be loaded.</p>}
      <p className="muted" role="status">
        {status}
      </p>
    </section>
  );
}
