import { createContext, useContext } from "react";

/**
 * True inside a proctored checkpoint (ADR-0030). Code in a question is then shown only: no Try
 * it, Copy or step-through trace, which would run the program and give the answer away.
 */
export const ProctoredContext = createContext(false);

export function useProctored(): boolean {
  return useContext(ProctoredContext);
}
