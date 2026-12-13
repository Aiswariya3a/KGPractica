/** Plain-language first line for program errors (DESIGN §11: summary first, detail on request). */

export interface ErrorExplanation {
  summary: string;
  /** 1-based line in the learner's code, when known. */
  line?: number;
}

const PYTHON: Record<string, string> = {
  SyntaxError: "Python couldn't read this line. Check for a missing bracket, colon or quote.",
  IndentationError: "The indentation (spaces at the start of a line) doesn't line up.",
  TabError: "Tabs and spaces are mixed in the indentation.",
  NameError: "A name is used before it has a value. Check the spelling, or set it first.",
  TypeError: "A value of the wrong type was used, for example adding text to a number.",
  ValueError: "A value has the right type but can't be used, for example int('abc').",
  ZeroDivisionError: "The program divided by zero.",
  IndexError: "A list position is outside the list.",
  KeyError: "A dictionary key doesn't exist.",
  AttributeError: "A value doesn't have the attribute or method that was used.",
  EOFError: "The program asked for more input than it was given.",
  RecursionError: "A function called itself too many times without stopping.",
  ModuleNotFoundError: "That module isn't available here. Only Python's standard library is.",
  ImportError: "That module isn't available here. Only Python's standard library is.",
  AssertionError: "An assertion failed.",
  FileNotFoundError: "The program tried to open a file that doesn't exist.",
  UnboundLocalError: "A variable inside a function is used before it is set there.",
  OverflowError: "A number became too large.",
  MemoryError: "The program ran out of memory.",
};

export function explainPythonError(stderr: string): ErrorExplanation | null {
  const lines = stderr.trimEnd().split("\n");
  const last = lines.findLast((l) => /^[A-Za-z_][\w.]*(Error|Exception|Exit)\b/.test(l));
  if (!last) return null;
  const type = last.split(":")[0]?.split(".").pop() ?? "";
  const lineMatches = [...stderr.matchAll(/File "main\.py", line (\d+)/g)];
  const lastLine = lineMatches.at(-1)?.[1];
  const summary = PYTHON[type] ?? `The program stopped with ${type}.`;
  return lastLine ? { summary, line: Number(lastLine) } : { summary };
}

/** Clang diagnostics: the first error, with its line in `main.c`; or a crash. */
export function explainCError(stderr: string): ErrorExplanation | null {
  const error = /^main\.c:(\d+):\d+: error: (.*)$/m.exec(stderr);
  if (error) {
    return { summary: `The compiler found a problem: ${error[2] ?? ""}`, line: Number(error[1]) };
  }
  if (/The program crashed/.test(stderr)) {
    return {
      summary: "The program crashed, for example by reading outside an array or calling abort().",
    };
  }
  return null;
}

export function explainSqlError(stderr: string): ErrorExplanation | null {
  const message = /^Error: (.*)$/m.exec(stderr)?.[1];
  if (!message) return null;
  if (/no such table/i.test(message))
    return { summary: "A table name doesn't exist in this dataset." };
  if (/no such column/i.test(message))
    return { summary: "A column name doesn't exist in that table." };
  if (/syntax error/i.test(message))
    return { summary: "SQLite couldn't read the query. Check keywords, commas and quotes." };
  if (/in-memory/i.test(message))
    return { summary: "Only in-memory databases can be attached here." };
  return { summary: "SQLite reported an error." };
}
