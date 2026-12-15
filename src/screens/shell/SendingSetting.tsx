import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import { GITHUB_STATUS_KEY, useGitHubServices } from "../github/services";
import { sentAt } from "../submissions/submitText";

/**
 * Settings → Sending to your trainer (ADR-0027). Sending is automatic, so this only says how it
 * stands; the Submissions page (no longer in the top bar) has the details and "Send now".
 */
export function SendingSetting({ contentId }: { contentId: string }) {
  const services = useGitHubServices();
  const github = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status });
  const status = useQuery({
    queryKey: ["submission-status", contentId],
    queryFn: () => services.submissionStatus(contentId),
  });
  const account = github.data?.account;
  return (
    <section className="card" aria-labelledby="sending-title">
      <h2 id="sending-title">Sending to your trainer</h2>
      <p>
        Your work is sent to your trainer by itself each time you pass a level or finish a
        checkpoint. Without the internet it waits, and goes when you are back online.
      </p>
      {github.isSuccess && (
        <p className="muted">
          {account
            ? status.data?.last
              ? `Connected as ${account.login}. Last sent at ${sentAt(status.data.last.confirmed_at)}.`
              : `Connected as ${account.login}. Nothing has been sent yet.`
            : "GitHub isn't connected, so nothing can be sent yet."}
          {status.data?.pending && " Some work is waiting to be sent."}
        </p>
      )}
      <p>
        <Link to={routes.submissions}>
          {account ? "See what is sent, or send now" : "Connect GitHub"}
        </Link>
      </p>
    </section>
  );
}
