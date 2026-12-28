import type { Adjustment, Filters } from "./api";
import { setPriority } from "./filters";

export function applyAdjustment(f: Filters, option: Adjustment): Filters | null {
  if (option.kind === "radius") {
    return option.value > f.radius && option.value <= 500 ? { ...f, radius: option.value } : null;
  }
  if (option.kind === "prefer") {
    if (!f.required.includes(option.value) || f.preferred.length >= 10 || f.avoided.includes(option.value)) return null;
    return setPriority(f, option.value, "preferred");
  }
  const choice = f.choices[0];
  if (f.choices.length !== 1 || !choice.min_year || option.value < 1900 || option.value !== choice.min_year - 1) return null;
  return { ...f, choices: [{ ...choice, min_year: option.value }] };
}

export const undoLabel = { prefer: "Undo priority change", radius: "Undo radius change", year: "Undo year change" };

export function changeName(filters: Filters, option: Adjustment) {
  if (option.kind === "radius") return (filters.under_radius ? "Under " : "Within ") + option.value + " mi";
  if (option.kind === "year") return "Include " + option.value + " models";
  return option.value + " preferred";
}
