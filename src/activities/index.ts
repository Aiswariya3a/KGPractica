import { ActivityRegistry } from "./registry";
import { multiSelect, multipleChoice } from "./renderers/Choice";
import { codeEditor, debugging } from "./renderers/Code";
import { fillBlanks } from "./renderers/FillBlanks";
import { practicalTask, shortAnswer } from "./renderers/FreeText";
import { matching } from "./renderers/Matching";
import { ordering } from "./renderers/Ordering";
import { predictOutput } from "./renderers/PredictOutput";
import { projectStep } from "./renderers/ProjectStep";
import { regex } from "./renderers/Regex";
import { sqlQuery } from "./renderers/SqlQuery";
import { tdd } from "./renderers/Tdd";

/** Every renderer in this build, registered explicitly in a fixed order. */
export const activityRegistry = new ActivityRegistry()
  .register(multipleChoice)
  .register(multiSelect)
  .register(fillBlanks)
  .register(matching)
  .register(ordering)
  .register(shortAnswer)
  .register(practicalTask)
  .register(predictOutput)
  .register(codeEditor)
  .register(debugging)
  .register(projectStep)
  .register(sqlQuery)
  .register(regex)
  .register(tdd);
