import { useSendState } from "./autoSubmit";
import { noticeText } from "./submitText";

/**
 * One quiet line about sending work to the trainer (ADR-0027). Work is sent automatically after
 * each passed level and finished checkpoint; this only says how that went. Plain wording only
 * (DESIGN §11.12): the GitHub address and commit are in Profile & GitHub under Details.
 */
export function SendStatus({ contentId }: { contentId: string }) {
  const state = useSendState(contentId);
  switch (state.kind) {
    case "idle":
      return null;
    case "sending":
      return (
        <p role="status" className="send-status">
          <span className="spinner" aria-hidden="true" /> Sending your work to your trainer…
        </p>
      );
    case "sent":
      return state.notice ? (
        <p className="send-status" role="note">
          {noticeText(state.notice)}
        </p>
      ) : null;
    case "waiting":
      return (
        <p role="status" className="send-status">
          Waiting for GitHub. Sending will retry automatically.
        </p>
      );
    case "not_set_up":
      return (
        <p role="status" className="send-status">
          Connect GitHub in Settings → Profile &amp; GitHub to send your work.
        </p>
      );
  }
}
