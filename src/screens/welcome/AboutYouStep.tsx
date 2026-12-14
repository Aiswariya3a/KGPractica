import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { StudentProfile } from "../../ipc/bindings/StudentProfile";
import { setStudentProfile } from "../../ipc/commands";
import { Button } from "../../ui/components/Button";

export const STUDENT_PROFILE_KEY = ["student-profile"];

function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

/**
 * Name and register number (ADR-0021): asked once at first setup, shown back for confirmation,
 * then checked and saved by the app. The register number names the learner's GitHub copy of
 * each course, so the trainer can tell students apart even when names match.
 */
export function AboutYouForm({
  initial,
  example,
  saveLabel = "Yes, these are right",
  onSaved,
  onCancel,
  save = setStudentProfile,
}: {
  initial?: StudentProfile | null;
  example: string;
  saveLabel?: string;
  onSaved: (profile: StudentProfile) => void;
  onCancel?: () => void;
  save?: (name: string, registerNumber: string) => Promise<StudentProfile>;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "");
  const [register, setRegister] = useState(initial?.register_number ?? "");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; register?: string; form?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const registerRef = useRef<HTMLInputElement>(null);

  function review(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Enter your name.";
    if (!register.trim()) next.register = "Enter your register number.";
    setErrors(next);
    if (next.name) nameRef.current?.focus();
    else if (next.register) registerRef.current?.focus();
    else setConfirming(true);
  }

  async function confirm() {
    setSaving(true);
    try {
      const saved = await save(name, register);
      queryClient.setQueryData(STUDENT_PROFILE_KEY, (old: unknown) =>
        typeof old === "object" && old !== null ? { ...old, profile: saved } : old,
      );
      onSaved(saved);
    } catch (e: unknown) {
      const message = isAppError(e) ? describeError(e) : "Your details could not be saved.";
      // The app says which field is wrong; put the message next to it.
      setErrors(/register number/i.test(message) ? { register: message } : { name: message });
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  if (confirming) {
    return (
      <div className="about-confirm" role="group" aria-labelledby={`${id}-check`}>
        <h3 id={`${id}-check`}>Check your details</h3>
        <dl className="dl-grid">
          <dt>Name</dt>
          <dd>{name.trim().replace(/\s+/g, " ")}</dd>
          <dt>Register number</dt>
          <dd className="mono">{register.replace(/\s+/g, "").toUpperCase()}</dd>
        </dl>
        <p className="muted">
          Your trainer finds your work by your register number. Your name and register number are
          included with your submissions, which are public on GitHub.
        </p>
        <div className="btn-row">
          <Button variant="primary" onClick={() => void confirm()} disabled={saving}>
            {saving ? "Saving…" : saveLabel}
          </Button>
          <Button onClick={() => setConfirming(false)} disabled={saving}>
            Change
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={review} className="about-form">
      <div className="field">
        <label htmlFor={`${id}-name`}>Your name</label>
        <input
          type="text"
          ref={nameRef}
          id={`${id}-name`}
          autoComplete="name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${id}-name-error` : undefined}
        />
        {errors.name && (
          <p id={`${id}-name-error`} className="field-error" role="alert">
            {errors.name}
          </p>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${id}-reg`}>Register number</label>
        <input
          type="text"
          ref={registerRef}
          id={`${id}-reg`}
          className="mono"
          autoComplete="off"
          spellCheck={false}
          value={register}
          maxLength={40}
          onChange={(e) => setRegister(e.target.value)}
          aria-invalid={errors.register ? true : undefined}
          aria-describedby={`${id}-reg-hint${errors.register ? ` ${id}-reg-error` : ""}`}
        />
        <p id={`${id}-reg-hint`} className="muted">
          Your full register number, like <span className="mono">{example}</span>. Small letters are
          fine.
        </p>
        {errors.register && (
          <p id={`${id}-reg-error`} className="field-error" role="alert">
            {errors.register}
          </p>
        )}
      </div>
      <div className="btn-row">
        <Button variant="primary" type="submit">
          Continue
        </Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
