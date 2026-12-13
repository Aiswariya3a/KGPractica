import { useState, useSyncExternalStore } from "react";
import { assetUrl, resolveCoursePath } from "../../content/assetUrl";
import { openExternalUrl, openVideoEmbed } from "../../ipc/commands";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { useLessonContext } from "../context";
import { Transcript } from "./Transcript";
import { Unsupported } from "./Unsupported";

const PROVIDERS: Record<string, string> = { youtube: "YouTube", vimeo: "Vimeo" };

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

/** Local video with required captions; never autoplays (ADR-0017). */
export function LocalVideo({
  src,
  captions,
  title,
  poster,
}: Record<"src" | "captions" | "title", string> & { poster?: string }) {
  const { contentId } = useLessonContext();
  const video = resolveCoursePath(src);
  const track = resolveCoursePath(captions);
  const posterPath = poster ? resolveCoursePath(poster) : null;
  if (!video || !track) return <Unsupported what="This video" />;
  return (
    <figure className="lesson-figure">
      <video
        controls
        preload="metadata"
        poster={posterPath ? assetUrl(contentId, posterPath) : undefined}
        aria-label={title}
        crossOrigin="anonymous"
      >
        <source src={assetUrl(contentId, video)} />
        <track
          kind="captions"
          src={assetUrl(contentId, track)}
          srcLang="en"
          label="Captions"
          default
        />
      </video>
      <figcaption>{title}</figcaption>
    </figure>
  );
}

/** Click-to-load online video in a separate window; nothing is requested before consent. */
export function VideoEmbed({
  provider,
  id,
  title,
  transcript,
}: Record<"provider" | "id" | "title" | "transcript", string>) {
  const online = useOnline();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = PROVIDERS[provider];
  if (!name) return <Unsupported what={`Video from “${provider}”`} />;
  return (
    <section className="media-card" aria-label={`Online video: ${title}`}>
      <p className="media-title">
        <span aria-hidden="true">▶ </span>
        {title}
      </p>
      {online ? (
        <Button variant="primary" onClick={() => setConfirming(true)}>
          Play online video
        </Button>
      ) : (
        <p role="status">Online video unavailable offline. The transcript is below.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <Transcript path={transcript} open={!online} />
      {confirming && (
        <Dialog
          title={`Open ${name}?`}
          onCancel={() => setConfirming(false)}
          actions={
            <>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirming(false);
                  openVideoEmbed(provider, id, title).catch(() =>
                    setError("The video window could not be opened."),
                  );
                }}
              >
                Open {name}
              </Button>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
            </>
          }
        >
          <p>
            This video plays from {name} in a separate window. {name} receives a request from your
            computer and may collect data about it. You can read the transcript here instead.
          </p>
        </Dialog>
      )}
    </section>
  );
}

/** Core `video-link` directive: opens in the system browser after confirmation. */
export function VideoLink({
  url,
  title,
  transcript,
}: Record<"url" | "title" | "transcript", string>) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="media-card" aria-label={`Video link: ${title}`}>
      <p className="media-title">
        <span aria-hidden="true">▶ </span>
        {title}
      </p>
      <Button onClick={() => setConfirming(true)}>Open video in browser</Button>
      {error && <p role="alert">{error}</p>}
      <Transcript path={transcript} />
      {confirming && (
        <ExternalLinkDialog url={url} onDone={() => setConfirming(false)} onError={setError} />
      )}
    </section>
  );
}

export function ExternalLinkDialog({
  url,
  onDone,
  onError,
}: {
  url: string;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  return (
    <Dialog
      title="Open in your browser?"
      onCancel={onDone}
      actions={
        <>
          <Button
            variant="primary"
            onClick={() => {
              onDone();
              openExternalUrl(url).catch(() => onError("The link could not be opened."));
            }}
          >
            Open link
          </Button>
          <Button onClick={onDone}>Cancel</Button>
        </>
      }
    >
      <p>This leaves KGPractica and opens:</p>
      <p className="mono break">{url}</p>
    </Dialog>
  );
}
