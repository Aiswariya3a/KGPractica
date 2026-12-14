import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { Stepper } from "../../ui/components/Stepper";
import { ForkLinker } from "../github/ForkLinker";
import { errorText, GitHubConnect, GitHubNotConfigured } from "../github/GitHubConnect";
import { GITHUB_STATUS_KEY, useGitHubServices } from "../github/services";
import { SETUP_STEPS } from "./WelcomeScreen";

/**
 * Opens the course only once the learner's fork is linked (ADR-0019). Courses installed before
 * this rule, or whose fork step failed, finish setup here. The check itself is offline.
 */
export function CourseGate({
  course,
  onOtherCourse,
  children,
}: {
  course: InstalledCourse;
  onOtherCourse: () => void;
  children: ReactNode;
}) {
  const services = useGitHubServices();
  const fork = useQuery({
    queryKey: ["fork", course.content_id],
    queryFn: () => services.getFork(course.content_id),
    // Switching courses keeps the current screen while the new course is checked.
    placeholderData: (previous) => previous,
  });
  if (fork.isPending) return <StateView kind="loading" title="Opening your course…" />;
  if (fork.isError) {
    return (
      <StateView
        kind="error"
        title="Your course could not be opened"
        actions={<Button onClick={() => void fork.refetch()}>Try again</Button>}
      >
        <p>{errorText(fork.error)}</p>
      </StateView>
    );
  }
  if (fork.data) return <>{children}</>;
  return <FinishSetup course={course} onOtherCourse={onOtherCourse} />;
}

function FinishSetup({
  course,
  onOtherCourse,
}: {
  course: InstalledCourse;
  onOtherCourse: () => void;
}) {
  const services = useGitHubServices();
  const queryClient = useQueryClient();
  const github = useQuery({ queryKey: GITHUB_STATUS_KEY, queryFn: services.status, retry: false });
  const signedIn = !!github.data?.configured && !!github.data.account;

  let body;
  if (github.isPending) body = <p role="status">Checking GitHub…</p>;
  else if (github.isError) body = <p role="alert">{errorText(github.error)}</p>;
  else if (!github.data.configured) body = <GitHubNotConfigured />;
  else if (!github.data.account)
    body = (
      <>
        <p>First, connect the GitHub account your trainer knows you by.</p>
        <GitHubConnect services={services} />
      </>
    );
  else
    body = (
      <>
        <p>
          Signed in as <strong>@{github.data.account.login}</strong>. KGPractica will make your
          public copy of this course on GitHub, where your trainer can see your submissions. Your
          progress on this computer is kept as it is.
        </p>
        <ForkLinker
          contentId={course.content_id}
          services={services}
          onLinked={(record) => queryClient.setQueryData(["fork", course.content_id], record)}
        />
      </>
    );

  return (
    <main className="welcome">
      <div className="welcome-brand">
        <span className="brand-mark" aria-hidden="true">
          K
        </span>
        <span>KGPractica</span>
      </div>
      <h1>Finish setting up {course.title}</h1>
      <p className="welcome-lead">
        Every course now needs your own fork on GitHub, so your trainer can follow your work without
        any other server. This needs the internet once; learning stays offline after it.
      </p>
      <Stepper steps={SETUP_STEPS} current={signedIn ? 3 : 1} />
      <section className="card setup-card" aria-label="Finish setup">
        {body}
      </section>
      <div className="btn-row">
        <Button variant="ghost" onClick={onOtherCourse}>
          Use another course
        </Button>
      </div>
    </main>
  );
}
