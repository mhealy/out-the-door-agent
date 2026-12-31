import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { backup, forget, loadLibrary, readBackup, save } from "../garage/library";
import { blankPlan } from "../garage/model";
import { beginShopping } from "./workflow";
import { checkBackup, lastCheck } from "./backupCheck";

const privateAddress = "separate@unique-shop.example";
const setup = () => save(beginShopping({ ...blankPlan(), name: "New purchase" }, {
  mode: "connected", address: privateAddress, zip: "85201",
}));
const file = (content: string) => new File([content], "copy.json", { type: "application/json" });

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("records only a verified match, never trusts metadata alone, and forgets its date on deletion", async () => {
  const plan = await setup();
  const content = backup(plan);
  expect(lastCheck(plan)).toBeUndefined();
  expect(await checkBackup(plan, file(content.replace("85201", "85010")))).toBe("different");
  expect(await checkBackup(plan, file(content.replace(plan.name, "Other purchase")))).toBe("different");
  expect(lastCheck(plan)).toBeUndefined();
  const candidate = readBackup(content);
  expect(candidate.id).not.toEqual(plan.id);
  expect(candidate.shopping?.mode).toBe("copy");
  expect(await checkBackup(plan, file(backup(candidate)))).toBe("other");
  expect(await checkBackup(plan, file(content))).toBe("match");
  const stamp = lastCheck(plan);
  expect(stamp?.current).toBe(true);
  expect(stamp?.at).toMatch(/^\d{4}-\d\d-\d\dT/);
  expect(JSON.stringify(localStorage)).not.toMatch(/85201|separate@|unique-shop|New purchase|copy\.json|connected/);
  expect((await loadLibrary()).plans).toEqual([plan]);
  const next = await save({ ...plan, name: "Changed" });
  expect(lastCheck(next)).toEqual({ ...stamp, current: false });
  expect(await checkBackup(next, file(content))).toBe("older");
  expect(await checkBackup(plan, file(content))).toBe("stale");
  expect(lastCheck(next)?.at).toBe(stamp?.at);
  expect(await checkBackup(next, file(backup(next)))).toBe("match");
  expect(lastCheck(next)?.current).toBe(true);
  await forget(next);
  expect(lastCheck(next)).toBeUndefined();
  expect(await checkBackup(next, file(backup(next)))).toBe("stale");
  expect(localStorage.length).toBe(0);
});

it("never reads oversized files, imports a brief, or treats an invalid file as proof", async () => {
  const plan = await setup();
  const large = file("small");
  Object.defineProperty(large, "size", { value: 50 * 1024 * 1024 + 1 });
  const read = vi.spyOn(large, "text");
  expect(await checkBackup(plan, large)).toBe("invalid");
  expect(read).not.toHaveBeenCalled();
  for (const contents of ["", "<html>Private price brief</html>", "{}", JSON.stringify(plan), backup(plan).slice(0, -1)]) {
    expect(await checkBackup(plan, file(contents))).toBe("invalid");
  }
  expect(lastCheck(plan)).toBeUndefined();
  await forget(plan);
});

it("can still check a downloaded file when this browser cannot remember the result", async () => {
  const plan = await setup();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  expect(await checkBackup(plan, file(backup(plan)))).toBe("temporary");
  expect(lastCheck(plan)).toBeUndefined();
  await forget(plan);
});
