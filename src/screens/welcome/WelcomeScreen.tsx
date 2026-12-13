import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { ContentDiagnostics } from "../../ipc/bindings/ContentDiagnostics";
import type { CoursePreview } from "../../ipc/bindings/CoursePreview";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import type { InstallStage } from "../../ipc/bindings/InstallStage";
import { checkGit, getAppInfo, installCourse, previewCourseSource } from "../../ipc/commands";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { GitCheckStep } from "./GitCheckStep";
import { InstallProgress } from "./InstallProgress";
import { InvalidContent } from "./InvalidContent";
import { PreviewStep } from "./PreviewStep";
import { SourceStep } from "./SourceStep";

type Step =
  | { kind: "source" }
  | { kind: "preview"; preview: CoursePreview }
  | { kind: "installing"; preview: CoursePreview }
  | { kind: "invalid"; preview: CoursePreview; diagnostics: ContentDiagnostics };

export interface WelcomeScreenProps {
  installed: InstalledCourse[];
  onOpenCourse: (contentId: string) => void;
  onInstalled: (course: InstalledCourse) => void;
  onCancel?: () => void;
}

/** Welcome and course setup (DESIGN §4): Git check, address, preview, install. */
export function WelcomeScreen({
  installed,
  onOpenCourse,
  onInstalled,
  onCancel,
}: WelcomeScreenProps) {
  const [step, setStep] = useState<Step>({ kind: "source" });
  const [url, setUrl] = useState("");
  const [stage, setStage] = useState<InstallStage | null>(null);
  const appInfo = useQuery({ queryKey: ["app-info"], queryFn: getAppInfo });
  const git = useQuery<Awaited<ReturnType<typeof checkGit>>, AppError>({
    queryKey: ["git-check"],
    queryFn: checkGit,
    retry: false,
  });

  const preview = useMutation<CoursePreview, AppError, string>({
    mutationFn: previewCourseSource,
    onSuccess: (data) => setStep({ kind: "preview", preview: data }),
  });
  const install = useMutation<
    Awaited<ReturnType<typeof installCourse>>,
    AppError,
    { preview: CoursePreview; refName: string }
  >({
    mutationFn: ({ refName }) => installCourse(url, refName, setStage),
    onMutate: ({ preview: p }) => {
      setStage("downloading");
      setStep({ kind: "installing", preview: p });
    },
    onSuccess: (result, { preview: p }) => {
      if (result.status === "installed") onInstalled(result.course);
      else setStep({ kind: "invalid", preview: p, diagnostics: result.diagnostics });
    },
    onError: (_error, { preview: p }) => setStep({ kind: "preview", preview: p }),
  });

  let body;
  if (git.isPending) {
    body = <StateView kind="loading" title="Checking for Git…" />;
  } else if (git.isError) {
    body = (
      <StateView
        kind="error"
        title="Git could not be checked"
        actions={<Button onClick={() => void git.refetch()}>Try again</Button>}
      >
        <p>{describeError(git.error)}</p>
      </StateView>
    );
  } else if (git.data.status !== "ready") {
    body = (
      <GitCheckStep
        check={git.data}
        os={appInfo.data?.os}
        onRetry={() => void git.refetch()}
        retrying={git.isFetching}
      />
    );
  } else if (step.kind === "source") {
    body = (
      <SourceStep
        initialUrl={url}
        busy={preview.isPending}
        error={preview.error ? describeError(preview.error) : null}
        onSubmit={(value) => {
          setUrl(value);
          preview.mutate(value);
        }}
      />
    );
  } else if (step.kind === "preview") {
    body = (
      <PreviewStep
        preview={step.preview}
        error={install.error ? describeError(install.error) : null}
        onBack={() => {
          install.reset();
          preview.reset();
          setStep({ kind: "source" });
        }}
        onInstall={(refName) => install.mutate({ preview: step.preview, refName })}
      />
    );
  } else if (step.kind === "installing") {
    body = <InstallProgress current={stage} />;
  } else {
    body = (
      <InvalidContent
        diagnostics={step.diagnostics}
        onBack={() => setStep({ kind: "preview", preview: step.preview })}
      />
    );
  }

  return (
    <main className="welcome">
      <h1>Welcome to KGPractica</h1>
      <p>
        Your lessons, practice, and progress stay on this computer and work offline. Courses are
        downloaded from public GitHub repositories. You don&apos;t need a GitHub account to start;
        you&apos;ll only sign in later if you submit your work.
      </p>
      {installed.length > 0 && step.kind === "source" && (
        <section className="card" aria-labelledby="installed-title">
          <h2 id="installed-title">Your courses</h2>
          <ul className="steps">
            {installed.map((c) => (
              <li key={c.content_id}>
                <Button onClick={() => onOpenCourse(c.content_id)}>Open {c.title}</Button>
                <span className="muted">version {c.content_version}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {body}
      {onCancel && step.kind !== "installing" && (
        <div className="btn-row">
          <Button variant="ghost" onClick={onCancel}>
            Back to my course
          </Button>
        </div>
      )}
    </main>
  );
}
