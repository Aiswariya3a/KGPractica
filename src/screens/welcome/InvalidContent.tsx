import type { ContentDiagnostics } from "../../ipc/bindings/ContentDiagnostics";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";

export function InvalidContent({
  diagnostics,
  onBack,
}: {
  diagnostics: ContentDiagnostics;
  onBack: () => void;
}) {
  const errors = diagnostics.diagnostics.filter((d) => d.severity === "error");
  return (
    <StateView
      kind="unsupported"
      title="This course can't be opened"
      actions={
        <Button variant="primary" onClick={onBack}>
          Choose another version
        </Button>
      }
    >
      <p>
        The course content has {errors.length} problem{errors.length === 1 ? "" : "s"}, so nothing
        was installed. Send this list to your trainer: they can fix the course, or it may need a
        newer KGPractica.
      </p>
      <ul className="diagnostics" style={{ textAlign: "left" }}>
        {errors.map((d, i) => (
          <li key={`${d.code}-${String(i)}`}>
            <strong>{d.message}</strong>
            <br />
            <span className="muted mono">
              {[d.file, d.location, d.code]
                .filter((part): part is string => Boolean(part))
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </StateView>
  );
}
