import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { useState } from "react";
import { routes } from "../../app/routes";
import { learningView } from "../../ipc/commands";

export function PracticeInsights({
  contentId,
  compact = false,
}: {
  contentId: string;
  compact?: boolean;
}) {
  const client = useQueryClient();
  const [dismissed, dismiss] = useState(false);
  const key = ["practice-insights", contentId];
  const view = useQuery({
    queryKey: key,
    queryFn: () => learningView(contentId, "read"),
    retry: false,
    networkMode: "always",
  });
  const update = useMutation({
    networkMode: "always",
    mutationFn: (action: "enable" | "disable" | "reset") => learningView(contentId, action),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const data = view.data;
  if (!data) return null;
  const next = data.insights[0];
  if (compact) {
    if (!next || !next.review || dismissed) return null;
    return (
      <aside className="practice-tip" aria-label="Optional practice">
        <div>
          <span className="eyeline">Optional review · {next.title}</span>
          <details>
            <summary>Why this exercise?</summary>
            <p>
              You missed this exercise on your first recorded unaided try. Replaying it is optional
              and won’t change your checkpoint score.
            </p>
          </details>
        </div>
        <Link className="btn btn-secondary" to={routes.level(next.module, next.activity)}>
          Review {next.label}
        </Link>
        <button type="button" className="btn" onClick={() => dismiss(true)}>
          Dismiss
        </button>
      </aside>
    );
  }
  return (
    <details className="learning-panel">
      <summary>Practice insights · {data.enabled ? "On" : "Off"}</summary>
      <p>
        Estimates use your first unassisted try per level in the latest 512 eligible attempts on
        this device. These experimental estimates stay on this computer and never affect grades.
      </p>
      {data.enabled &&
        (!next ? (
          <p>Complete practice without hints to see your first insight.</p>
        ) : (
          <div className="evidence-list">
            {data.insights.map((i) => (
              <div className="evidence-line" key={i.module + "/" + i.activity}>
                <strong>{i.title}</strong>
                <span>
                  {i.correct} of {i.attempts} correct
                </span>
                <span>
                  {i.estimate === null
                    ? "More evidence needed"
                    : String(i.estimate) + "% estimated mastery"}
                </span>
                <Link to={routes.level(i.module, i.activity)}>Practise</Link>
              </div>
            ))}
          </div>
        ))}
      <button
        className="btn btn-secondary"
        disabled={update.isPending}
        onClick={() => update.mutate(data.enabled ? "disable" : "enable")}
      >
        {data.enabled ? "Turn off suggestions" : "Enable suggestions"}
      </button>
      {next && (
        <button className="btn" disabled={update.isPending} onClick={() => update.mutate("reset")}>
          Start estimates from now
        </button>
      )}
      {update.isError && <p role="alert">Could not update your practice preferences.</p>}
    </details>
  );
}
