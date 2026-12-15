import { Link } from "react-router";
import { routes } from "../../app/routes";
import { CheckCircleIcon } from "../../ui/icons";
import { useSendState } from "./autoSubmit";
import { noticeText, sentAt } from "./submitText";

/**
 * One quiet line about sending work to the trainer (ADR-0027). Work is sent automatically after
 * each passed level and finished checkpoint; this only says how that went. Plain wording only
 * (DESIGN §11.12): the GitHub address and commit are on the Submissions page under Details.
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
      return (
        <div role="status" className="send-status is-sent">
          <p>
            <CheckCircleIcon /> Sent to your trainer at {sentAt(state.at)}.
          </p>
          {state.notice && <p role="note">{noticeText(state.notice)}</p>}
        </div>
      );
    case "waiting":
      return (
        <p role="status" className="send-status">
          Saved on this computer. It will be sent to your trainer when GitHub can be reached.
        </p>
      );
    case "not_set_up":
      return (
        <p role="status" className="send-status">
          Saved on this computer. To send your work to your trainer,{" "}
          <Link to={routes.submissions}>connect GitHub on the Submissions page</Link>.
        </p>
      );
  }
}
