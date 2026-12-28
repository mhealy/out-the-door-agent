import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { failureAnnotation } from "../../e2e/checks";

const location = (file: string, line: number) => ({ file: resolve(file), line, column: 1 });
const check = { location: location("portable/tests/garage.spec.ts", 23), expectedStatus: "passed" } as const;
const failed = {
  status: "failed",
  error: { location: location("e2e/inspection.ts", 39), message: "Private example", stack: "/local/path" },
} as const;

describe("browser failure annotations", () => {
  it("links both the failing assertion and its scenario without printing the error", () => {
    expect(failureAnnotation(check, failed, "phone")).toBe(
      "::error file=frontend/e2e/inspection.ts,line=39,title=Playwright phone::" +
      "The phone test at frontend/portable/tests/garage.spec.ts line 23 failed.",
    );
  });

  it("identifies the synthetic inventory case without including a provider or buyer message", () => {
    const scenario = { ...check, location: location("inventory/journey.spec.ts", 41) };
    expect(failureAnnotation(scenario, failed, "desktop")).toBe(
      "::error file=frontend/e2e/inspection.ts,line=39,title=Playwright desktop::" +
      "The desktop test at frontend/inventory/journey.spec.ts line 41 failed.",
    );
    expect(failureAnnotation({ ...check, location: location("inventory/raw.csv", 2) }, failed)).toBeUndefined();
  });

  it("uses the case location if an exception points outside the suite", () => {
    const result = { status: "timedOut", error: { ...failed.error, location: location("../elsewhere.ts", 1) } } as const;
    expect(failureAnnotation(check, result, "unknown\nname")).toBe(
      "::error file=frontend/portable/tests/garage.spec.ts,line=23,title=Playwright browser::" +
      "The browser test at frontend/portable/tests/garage.spec.ts line 23 timed out.",
    );
  });

  it("omits expected outcomes, skipped tests and invalid file names", () => {
    expect(failureAnnotation(check, { status: "passed" })).toBeUndefined();
    expect(failureAnnotation(check, { status: "skipped" })).toBeUndefined();
    expect(failureAnnotation({ ...check, expectedStatus: "failed" }, failed)).toBeUndefined();
    expect(failureAnnotation({ ...check, location: location("e2e/bad,property.ts", 1) }, failed)).toBeUndefined();
  });
});
