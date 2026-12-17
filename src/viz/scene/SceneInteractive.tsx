import { useId, useMemo, useState } from "react";
import { Unsupported } from "../../markdown/blocks/Unsupported";
import { Stepper } from "../Stepper";
import { SceneView } from "./SceneView";
import { parseScene } from "./types";

/**
 * viz:scene@1: an animated concept scene (ADR-0029). When the course gives several scenarios
 * ("Push accepted", "Push rejected"), the learner switches between them; each starts at step 1.
 */
export function SceneInteractive({ data }: { data: unknown }) {
  // Stable across renders, so travelling messages are not restarted when the stepper re-renders.
  const scene = useMemo(() => parseScene(data), [data]);
  const [scenarioId, setScenarioId] = useState(scene?.scenarios[0]?.id ?? "");
  const groupName = useId();
  if (!scene)
    return (
      <Unsupported what="This visualization" detail="Its data is not in the expected format." />
    );
  const scenario = scene.scenarios.find((s) => s.id === scenarioId) ?? scene.scenarios[0];
  if (!scenario) return null;
  return (
    <figure className="interactive scene-figure">
      <figcaption>{scene.description}</figcaption>
      {scene.scenarios.length > 1 ? (
        <fieldset className="scene-scenarios">
          <legend className="visually-hidden">Example to show</legend>
          {scene.scenarios.map((s) => (
            <label key={s.id} className={s.id === scenario.id ? "checked" : undefined}>
              <input
                type="radio"
                name={groupName}
                value={s.id}
                checked={s.id === scenario.id}
                onChange={() => setScenarioId(s.id)}
              />
              {s.label}
            </label>
          ))}
        </fieldset>
      ) : null}
      <Stepper
        key={scenario.id}
        label={`${scene.description} ${scenario.label}`}
        count={scenario.steps.length}
        caption={(i) => scenario.steps[i]?.caption ?? ""}
      >
        {(i) => <SceneView data={scene} steps={scenario.steps} index={i} />}
      </Stepper>
    </figure>
  );
}
