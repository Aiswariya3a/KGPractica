import {
  checkAppUpdate,
  getAppUpdateStatus,
  installAppUpdate,
  setAppUpdateAutoCheck,
} from "../../ipc/commands";
import type { AppUpdateServices } from "./AppUpdates";

export const APP_UPDATE_SERVICES: AppUpdateServices = {
  status: getAppUpdateStatus,
  setAutoCheck: setAppUpdateAutoCheck,
  check: checkAppUpdate,
  install: installAppUpdate,
};
