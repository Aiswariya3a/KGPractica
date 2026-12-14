import {
  applyContentUpdate,
  cancelContentUpdate,
  checkContentUpdate,
  prepareContentUpdate,
  rollbackContentUpdate,
} from "../../ipc/commands";
import type { UpdateServices } from "./ContentUpdates";

/** The real course-update services, shared by Settings and the course page. */
export const CONTENT_UPDATE_SERVICES: UpdateServices = {
  check: checkContentUpdate,
  prepare: prepareContentUpdate,
  apply: applyContentUpdate,
  cancel: cancelContentUpdate,
  rollback: rollbackContentUpdate,
};
