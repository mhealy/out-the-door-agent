import { describe, expect, it } from "vitest";
import { blankPlan } from "./model";
import { backup, readBackup } from "./library";
import { TabLibrary } from "./tabLibrary";

describe("portable purchases", () => {
  it("keeps private records confined to one session and requires an explicit export", () => {
    const tab = new TabLibrary();
    const another = new TabLibrary();
    const first = tab.save({ ...blankPlan(), name: "Corolla" });
    expect(tab.all()).toEqual([first]);
    expect(another.all()).toEqual([]);
    const restored = another.save(readBackup(backup(first)));
    expect(restored.id).not.toBe(first.id);
    expect(restored.name).toBe(first.name);
    tab.remove(first);
    expect(tab.all()).toEqual([]);
    expect(another.all()).toEqual([restored]);
  });

  it("never silently replaces a newer copy or mutates a stored object by reference", () => {
    const tab = new TabLibrary();
    const first = tab.save({ ...blankPlan(), name: "Family car" });
    const second = tab.save({ ...first, budget: "34500.05" });
    second.name = "accidental mutation";
    tab.all()[0].name = "also invalid";
    expect(tab.all()[0]).toMatchObject({ name: "Family car", budget: "34500.05", revision: 2 });
    expect(() => tab.save(first)).toThrow(/newer/i);
    expect(() => tab.remove(first)).toThrow(/newer/i);
    tab.remove(second);
    expect(() => tab.save(second)).toThrow(/deleted/i);
    expect(() => tab.save(blankPlan())).toThrow();
  });
});
