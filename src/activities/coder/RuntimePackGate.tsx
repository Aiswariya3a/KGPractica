import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { AvailablePack } from "../../ipc/bindings/AvailablePack";
import type { PackProgress } from "../../ipc/bindings/PackProgress";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { useCoderServices } from "./services";

type Step =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "confirm"; pack: AvailablePack }
  | { kind: "installing"; progress: PackProgress | null }
  | { kind: "error"; message: string };

function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

function message(e: unknown): string {
  return isAppError(e) ? describeError(e) : "Something went wrong. Nothing was installed.";
}

function mib(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/**
 * Shows its children only when the runtime pack the app needs is installed (ADR-0015). The
 * network is used only after the learner asks: first to read the signed index for the size,
 * then, after they agree, to download.
 */
export function RuntimePackGate({
  name,
  version,
  label,
  children,
}: {
  name: string;
  version: string;
  label: string;
  children: ReactNode;
}) {
  const services = useCoderServices();
  const queryClient = useQueryClient();
  const packs = useQuery({ queryKey: ["runtime-packs"], queryFn: () => services.packs.list() });
  const [step, setStep] = useState<Step>({ kind: "idle" });

  if (packs.isPending) return <p role="status">Checking the {label} runtime…</p>;
  if (packs.isError) return <p role="alert">{message(packs.error)}</p>;
  if (packs.data.installed.some((p) => p.name === name && p.version === version))
    return <>{children}</>;

  if (!packs.data.configured) {
    return (
      <div className="unsupported" role="note" aria-label="Runtime not available">
        <strong>
          <span aria-hidden="true">⚠ </span>This activity needs the {label} runtime, which
          can&apos;t be downloaded in this build of KGPractica.
        </strong>
        <p className="muted">
          Your other activities still work. Ask your trainer for a release build.
        </p>
      </div>
    );
  }

  async function check() {
    setStep({ kind: "checking" });
    try {
      setStep({ kind: "confirm", pack: await services.packs.check(name, version) });
    } catch (e: unknown) {
      setStep({ kind: "error", message: message(e) });
    }
  }

  async function install() {
    setStep({ kind: "installing", progress: null });
    try {
      await services.packs.install(name, version, (progress) =>
        setStep({ kind: "installing", progress }),
      );
      await queryClient.invalidateQueries({ queryKey: ["runtime-packs"] });
      setStep({ kind: "idle" });
    } catch (e: unknown) {
      setStep({ kind: "error", message: message(e) });
    }
  }

  const progress = step.kind === "installing" ? step.progress : null;
  const percent =
    progress?.stage === "downloading" && progress.total > 0
      ? Math.floor((100 * progress.done) / progress.total)
      : null;

  return (
    <section className="card runtime-gate" aria-labelledby={`pack-${name}`}>
      <h3 id={`pack-${name}`}>This activity needs the {label} runtime</h3>
      <p>
        It is downloaded once from KGPractica&apos;s GitHub releases, checked against
        KGPractica&apos;s signature, and then works offline. Nothing is downloaded until you agree.
      </p>
      {step.kind === "error" && (
        <p role="alert" className="form-error">
          {step.message}
        </p>
      )}
      {step.kind === "installing" ? (
        <div role="status">
          {percent !== null ? (
            <>
              <label htmlFor={`pack-${name}-progress`}>Downloading… {percent}%</label>
              <progress id={`pack-${name}-progress`} max={100} value={percent} />
            </>
          ) : (
            <p>
              {progress?.stage === "unpacking"
                ? "Checking and installing…"
                : "Preparing the download…"}
            </p>
          )}
        </div>
      ) : (
        <div className="btn-row">
          <Button
            variant="primary"
            onClick={() => void check()}
            disabled={step.kind === "checking"}
          >
            {step.kind === "checking" ? "Checking the download…" : `Get the ${label} runtime`}
          </Button>
        </div>
      )}
      {step.kind === "confirm" && (
        <Dialog
          title={`Download the ${label} runtime?`}
          onCancel={() => setStep({ kind: "idle" })}
          actions={
            <>
              <Button variant="primary" onClick={() => void install()}>
                Download {mib(step.pack.download_size)}
              </Button>
              <Button onClick={() => setStep({ kind: "idle" })}>Not now</Button>
            </>
          }
        >
          <p>
            KGPractica downloads {mib(step.pack.download_size)} from GitHub (version{" "}
            {step.pack.version}). It is installed only if its signature and checksums are correct.
          </p>
        </Dialog>
      )}
    </section>
  );
}
