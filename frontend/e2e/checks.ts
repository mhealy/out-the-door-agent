import { relative, resolve, sep } from "node:path";
import type { PlaywrightTestConfig } from "@playwright/test";
import type { Location, Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const frontend = resolve(import.meta.dirname, "..");

export const reporters: PlaywrightTestConfig["reporter"] = process.env.GITHUB_ACTIONS === "true"
  ? [["dot"], [import.meta.filename]]
  : undefined;

// Limit annotations to test locations. Titles, exceptions and traces can
// contain pasted text. The ordinary Playwright report stays in the job log.
function position(location?: Location) {
  if (!location || !Number.isSafeInteger(location.line) || location.line < 1) return;
  const file = relative(frontend, location.file).split(sep).join("/");
  if (/^(?:e2e|portable\/tests|assistant|inventory|mailbox)\/[\w.-]+\.ts$/.test(file)) {
    return { file: "frontend/" + file, line: location.line };
  }
}

export function failureAnnotation(
  test: Pick<TestCase, "location" | "expectedStatus">,
  result: Pick<TestResult, "status" | "error">,
  project?: string,
) {
  if (result.status === test.expectedStatus || result.status === "skipped") return;
  const view = project === "phone" || project === "desktop" ? project : "browser";
  const source = position(test.location);
  if (!source) return;
  const at = position(result.error?.location) ?? source;
  const outcome = result.status === "timedOut" ? "timed out"
    : result.status === "failed" ? "failed" : "had an unexpected result";
  return `::error file=${at.file},line=${at.line},title=Playwright ${view}::` +
    `The ${view} test at ${source.file} line ${source.line} ${outcome}.`;
}

export default class BrowserFailures implements Reporter {
  onTestEnd(test: TestCase, result: TestResult) {
    const annotation = failureAnnotation(test, result, test.parent.project()?.name);
    if (annotation) console.log("\n" + annotation);
  }
}
