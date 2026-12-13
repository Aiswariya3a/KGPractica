import { useLessonContext } from "../../markdown/context";
import { useVizServices } from "../services";
import { SqlStepsLauncher } from "./SqlStepsLauncher";

/** Reads `dataset="<name>"` from a fenced block's info string. */
export function datasetFromMeta(meta: string): string | undefined {
  return /(?:^|\s)dataset="([a-z0-9][a-z0-9-]{0,63})"/.exec(meta)?.[1];
}

/** A lesson's SQL example, run against the module's dataset only when asked. */
export function SqlTraceBlock({
  source,
  dataset,
}: {
  source: string;
  dataset: string | undefined;
}) {
  const { contentId, moduleId } = useLessonContext();
  const services = useVizServices();
  return (
    <SqlStepsLauncher
      getSource={() => source}
      loadDataset={() =>
        dataset ? services.dataset(contentId, moduleId, dataset) : Promise.resolve(undefined)
      }
    />
  );
}
