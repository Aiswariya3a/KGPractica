import type { ComponentType } from "react";
import type { ItemFeedback } from "../ipc/bindings/ItemFeedback";
import type { Response } from "../ipc/bindings/Response";

/** Props every renderer receives. Renderers are presentational: no IPC, no persistence. */
export interface RendererProps<D> {
  data: D;
  /** Unique per mounted activity, for element ids. */
  idPrefix: string;
  /** True while submitting and after a result, until "Try again". */
  disabled: boolean;
  /** Per-item correctness from the last attempt; never contains the right answer. */
  feedback: ItemFeedback[] | null;
  /** The current response, or `null` while it is incomplete. */
  onChange: (response: Response | null) => void;
}

export interface RendererSpec<D> {
  type: string;
  version: number;
  /** Narrows validated-but-untyped data; `null` shows a compatibility error. */
  parse: (data: unknown) => D | null;
  Component: ComponentType<RendererProps<D>>;
  /** Review activities are self-reviewed against `rubric` after submission (ADR-0005). */
  selfReview?: boolean;
}

/** A renderer with its data type erased, as stored in the registry. */
export interface RegisteredRenderer {
  type: string;
  version: number;
  selfReview: boolean;
  /** Whether the data fits the renderer; when false the host shows a compatibility error. */
  accepts: (data: unknown) => boolean;
  /** Created once at registration; parses `data` itself. */
  Render: ComponentType<RendererProps<unknown>>;
}
