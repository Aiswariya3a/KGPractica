import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { Accommodation } from "../../ipc/commands";

const CHOICES: { value: Accommodation; label: string }[] = [
  { value: "100", label: "Standard time" },
  { value: "125", label: "1.25 × time" },
  { value: "150", label: "1.5 × time" },
  { value: "200", label: "2 × time" },
  { value: "none", label: "No time limit" },
];

/** Settings → Accessibility: extra time for timed assessments (ADR-0008). */
export function AccommodationSetting({
  load,
  save,
}: {
  load: () => Promise<Accommodation>;
  save: (value: Accommodation) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const current = useQuery({ queryKey: ["accommodation"], queryFn: load });
  const [status, setStatus] = useState("");
  const id = useId();

  async function choose(value: Accommodation) {
    setStatus("Saving…");
    try {
      await save(value);
      queryClient.setQueryData(["accommodation"], value);
      // Assessment intros show the effective limit.
      void queryClient.invalidateQueries({ queryKey: ["assessment"] });
      setStatus("Saved.");
    } catch {
      setStatus("The setting could not be saved. Try again.");
    }
  }

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Accessibility</h2>
      <fieldset className="choices" disabled={!current.data}>
        <legend>Time for timed assessments</legend>
        <p className="muted">
          Timed assessments give you this much of their time limit. Your choice is recorded with
          each attempt, so your trainer can see it. It applies to attempts you start from now on.
        </p>
        {CHOICES.map((c) => (
          <div key={c.value} className="choice">
            <input
              type="radio"
              id={`${id}-${c.value}`}
              name={`${id}-accommodation`}
              checked={current.data === c.value}
              onChange={() => void choose(c.value)}
            />
            <label htmlFor={`${id}-${c.value}`}>{c.label}</label>
          </div>
        ))}
      </fieldset>
      {current.isError && <p role="alert">The current setting could not be loaded.</p>}
      <p className="muted" role="status">
        {status}
      </p>
    </section>
  );
}
