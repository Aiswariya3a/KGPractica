import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getStudentProfile } from "../../ipc/commands";
import { Button } from "../../ui/components/Button";
import { AboutYouForm, STUDENT_PROFILE_KEY } from "../welcome/AboutYouStep";

/**
 * The learner's name and register number (ADR-0021). A correction is saved as a new version;
 * the earlier one is kept and sent with the next submission, so the trainer sees every change.
 */
export function YourDetails() {
  const profile = useQuery({ queryKey: STUDENT_PROFILE_KEY, queryFn: getStudentProfile });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const p = profile.data?.profile;

  return (
    <section className="card" aria-labelledby="details-title">
      <h2 id="details-title">Your details</h2>
      {profile.isPending ? (
        <p role="status">Loading…</p>
      ) : profile.isError ? (
        <p role="alert">Your details could not be read.</p>
      ) : editing ? (
        <AboutYouForm
          initial={p ?? null}
          example={profile.data.register_example}
          saveLabel="Save my details"
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setSaved(true);
            void profile.refetch();
          }}
        />
      ) : (
        <>
          {p ? (
            <dl className="dl-grid">
              <dt>Name</dt>
              <dd>{p.name}</dd>
              <dt>Register number</dt>
              <dd className="mono">{p.register_number}</dd>
            </dl>
          ) : (
            <p>Not given yet.</p>
          )}
          {saved && <p role="status">Saved. Your trainer will see the change.</p>}
          <p className="muted">
            Only correct a mistake here. Your trainer sees every change with your next submission.
          </p>
          <div className="btn-row">
            <Button
              onClick={() => {
                setSaved(false);
                setEditing(true);
              }}
            >
              Correct my details
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
