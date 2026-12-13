import { Unsupported } from "../../markdown/blocks/Unsupported";
import { Stepper } from "../Stepper";
import { DsaState } from "./DsaView";
import { parseDsa } from "./types";

/** viz:dsa@1 with authored steps and captions (ADR-0016). */
export function DsaInteractive({ data }: { data: unknown }) {
  const dsa = parseDsa(data);
  if (!dsa)
    return (
      <Unsupported what="This visualization" detail="Its data is not in the expected format." />
    );
  return (
    <figure className="interactive">
      <figcaption>{dsa.description}</figcaption>
      <Stepper
        label={dsa.description}
        count={dsa.steps.length}
        caption={(i) => dsa.steps[i]?.caption ?? ""}
      >
        {(i) => {
          const step = dsa.steps[i];
          return step ? (
            <DsaState
              structures={dsa.structures}
              state={step.state}
              highlight={step.highlight ?? []}
            />
          ) : null;
        }}
      </Stepper>
    </figure>
  );
}
