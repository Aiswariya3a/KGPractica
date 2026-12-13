import type { ItemFeedback } from "../../ipc/bindings/ItemFeedback";
import { StatusBadge } from "../../ui/components/StatusBadge";

export function feedbackFor(feedback: ItemFeedback[] | null, item: string): boolean | undefined {
  return feedback?.find((f) => f.item === item)?.correct;
}

/** Icon + text mark next to an answered item (never color alone). */
export function Mark({ correct }: { correct: boolean | undefined }) {
  if (correct === undefined) return null;
  return correct ? (
    <StatusBadge tone="success">Correct</StatusBadge>
  ) : (
    <StatusBadge tone="danger">Not correct</StatusBadge>
  );
}

export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
