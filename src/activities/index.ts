import { ActivityRegistry } from "./registry";
import { multiSelect, multipleChoice } from "./renderers/Choice";
import { fillBlanks } from "./renderers/FillBlanks";
import { practicalTask, shortAnswer } from "./renderers/FreeText";
import { matching } from "./renderers/Matching";
import { ordering } from "./renderers/Ordering";
import { predictOutput } from "./renderers/PredictOutput";

/** Every renderer in this build, registered explicitly in a fixed order. */
export const activityRegistry = new ActivityRegistry()
  .register(multipleChoice)
  .register(multiSelect)
  .register(fillBlanks)
  .register(matching)
  .register(ordering)
  .register(shortAnswer)
  .register(practicalTask)
  .register(predictOutput);
