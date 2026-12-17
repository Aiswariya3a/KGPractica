import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { errorText, GitHubConnect } from "./GitHubConnect";
import { GITHUB_STATUS_KEY, type GitHubServices } from "./services";

/** The GitHub account: who is signed in, connect and disconnect. On Settings and Submissions. */
export function GitHubCard({ services }: { services: GitHubServices }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status });
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  async function disconnect() {
    setConfirmDisconnect(false);
    await services.disconnect();
    void queryClient.invalidateQueries({ queryKey: GITHUB_STATUS_KEY });
  }

  if (status.isPending) return <p role="status">Checking GitHub…</p>;
  if (status.isError) return <p role="alert">{errorText(status.error)}</p>;
  const s = status.data;

  return (
    <section className="card" aria-labelledby="github-title">
      <h2 id="github-title">GitHub account</h2>
      {!s.configured ? (
        <p role="note">
          GitHub sign-in is not set up in this build of KGPractica. Your progress is still saved on
          this computer.
        </p>
      ) : s.account ? (
        <>
          <p>
            <StatusBadge tone="success">Connected</StatusBadge> Signed in as{" "}
            <strong>@{s.account.login}</strong>.
          </p>
          {!s.persistent && (
            <p className="muted">
              This computer has no secure password store, so you will need to connect again next
              time you open KGPractica.
            </p>
          )}
          <Button onClick={() => setConfirmDisconnect(true)}>Disconnect</Button>
        </>
      ) : (
        <>
          <p>
            Connect your GitHub account to send your work to your trainer. KGPractica keeps the
            sign-in in your computer&apos;s secure password store, never in your files.
          </p>
          <GitHubConnect services={services} />
        </>
      )}
      {confirmDisconnect && (
        <Dialog
          title="Disconnect GitHub?"
          onCancel={() => setConfirmDisconnect(false)}
          actions={
            <>
              <Button variant="primary" onClick={() => void disconnect()}>
                Disconnect
              </Button>
              <Button onClick={() => setConfirmDisconnect(false)}>Cancel</Button>
            </>
          }
        >
          <p>
            KGPractica forgets the sign-in on this computer. Anything you already submitted stays on
            GitHub. To remove KGPractica&apos;s access completely, revoke it in your GitHub settings
            under Applications.
          </p>
        </Dialog>
      )}
    </section>
  );
}
