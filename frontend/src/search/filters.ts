import { requestedField, searchSchema, vinPattern, type Choice, type Filters, type Search, type Source } from "./api";
import { money } from "../garage/ui";

// Text stays editable while the user is typing a number, never coercing
// incomplete or malformed limits to zero or removing them during a search.
export type ChoiceFields = Record<keyof Choice, string>;
export type FilterDraft = Omit<Filters,
  "radius" | "choices" | "body" | "reference" | "max_mileage" | "price_limit" | "exterior" | "avoid_interior"> & {
  source: Source; pages: number; radius: string; choices: ChoiceFields[];
  max_mileage: string; price_limit: string; body: string; reference: string; exterior: string; avoid_interior: string;
};

export const emptyChoice: ChoiceFields = { make: "", model: "", trim: "", min_year: "", max_year: "" };
export const sourceName = { sample: "Practice market", dealer: "Dealer feed", autodev: "Auto.dev" };
export const conditionName = { any: "Any condition", new: "New", used: "Used", cpo: "Certified pre-owned" };
export { features } from "./features";
export const bodies = ["SUV", "Sedan", "Truck", "Minivan", "Hatchback", "Crossover", "Coupe", "Van", "Wagon", "Convertible", "Car"];
export const colors = ["Black", "Blue", "Gray", "Green", "Red", "Silver", "Tan", "White", "Brown", "Yellow", "Orange", "Beige"];
export type Priority = "required" | "preferred" | "avoided" | "none";
type Features = Pick<Filters, "required" | "preferred" | "avoided">;

export function featurePriority(fields: Features, name: string): Priority {
  return fields.required.includes(name) ? "required" : fields.preferred.includes(name) ? "preferred" :
    fields.avoided.includes(name) ? "avoided" : "none";
}

export function setPriority<T extends Features>(fields: T, name: string, priority: Priority): T {
  function next(group: keyof Features) {
    return group === priority ? [...new Set([...fields[group], name])] : fields[group].filter((x) => x !== name);
  }
  return { ...fields, required: next("required"), preferred: next("preferred"), avoided: next("avoided") };
}

export function initialSearch(source: Source, example = source === "sample"): Search {
  return { source, pages: 1, filters: {
    zip_code: source === "sample" ? "77002" : "", radius: 25, under_radius: false,
    choices: example ? [{ min_year: 2026, max_year: 2026, make: "Alder", model: "Cove", trim: "Touring" }] : [],
    condition: example ? "new" : "any", body: null, max_mileage: null, reference: null, reference_kind: "auto",
    price_limit: example ? "31000" : null, price_basis: "ad", under_price: false,
    required: example ? ["Heated seats"] : [], preferred: [], avoided: [], exterior: null, avoid_interior: null,
  } };
}

export function toDraft(search: Search): FilterDraft {
  const { source, pages, filters: f } = search;
  return {
    ...f, source, pages, body: f.body ?? "", reference: f.reference ?? "", radius: String(f.radius),
    max_mileage: String(f.max_mileage ?? ""), price_limit: f.price_limit ?? "", exterior: f.exterior ?? "",
    avoid_interior: f.avoid_interior ?? "",
    choices: f.choices.map((c) => ({
      make: c.make ?? "", model: c.model ?? "", trim: c.trim ?? "",
      min_year: String(c.min_year ?? ""), max_year: String(c.max_year ?? ""),
    })),
  };
}

function year(value: string) {
  if (!value) return null;
  if (!/^\d{4}$/.test(value) || Number(value) < 1900 || Number(value) > 2100) throw new Error("Enter a model year from 1900 to 2100.");
  return Number(value);
}

function vehicleName(raw: string) {
  return raw.trim().replace(/\s+/g, " ");
}

// Match Search.lookup and AutoDev's provider parameters. Use the same names
// as the submitted choices so an invisible spacing difference can't hide one.
export function providerNames(choices: ChoiceFields[]) {
  return (["make", "model"] as const).flatMap((key) => {
    const name = vehicleName(choices[0]?.[key] ?? "");
    if (!/^[\p{L}\p{N}_ .'-]+$/u.test(name) || vinPattern.test(name)) return [];
    return choices.every((c) => vehicleName(c[key]) === name) ? [name] : [];
  });
}

export function toSearch(draft: FilterDraft): Search {
  const { source, pages, ...fields } = draft;
  const choices = fields.choices.map((c) => {
    const min_year = year(c.min_year);
    const max_year = year(c.max_year);
    if (min_year && max_year && min_year > max_year) throw new Error("Check the order of your model years.");
    if (!Object.values(c).some((value) => value.trim())) throw new Error("Fill in a vehicle choice or remove it for all vehicles.");
    return {
      make: vehicleName(c.make) || null, model: vehicleName(c.model) || null, trim: vehicleName(c.trim) || null,
      min_year, max_year,
    };
  });
  if (!/^[0-9]{5}$/.test(fields.zip_code)) throw new Error("Use a five-digit US ZIP code.");
  if (!/^\d{1,3}$/.test(fields.radius) || Number(fields.radius) < 1 || Number(fields.radius) > 500) {
    throw new Error("Use a radius from 1 to 500 miles.");
  }
  if (fields.max_mileage && !/^\d{1,7}$/.test(fields.max_mileage)) throw new Error("Use whole miles for the odometer limit.");
  if (fields.reference && !/^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$/.test(fields.reference.trim())) {
    throw new Error("Use only the VIN or stock code, without a label.");
  }
  if (fields.reference && fields.reference_kind === "vin" && !vinPattern.test(fields.reference.trim())) {
    throw new Error("Check the full 17-character VIN.");
  }
  if (fields.price_limit && !/^(?=.*[1-9])[0-9]{1,8}(\.[0-9]{1,2})?$/.test(fields.price_limit)) {
    throw new Error("Enter a positive price limit with up to two decimal places.");
  }
  const result = searchSchema.safeParse({ source, pages, filters: {
    ...fields, choices, body: fields.body.trim() || null, reference: fields.reference.trim() || null,
    reference_kind: fields.reference.trim() ? fields.reference_kind : "auto",
    radius: Number(fields.radius), max_mileage: fields.max_mileage ? Number(fields.max_mileage) : null,
    price_limit: fields.price_limit || null, exterior: fields.exterior.trim() || null, avoid_interior: fields.avoid_interior.trim() || null,
  } });
  if (!result.success) throw new Error("Check your choices. Each equipment group can contain up to ten items.");
  return result.data;
}

export function choiceLabel(c: Choice) {
  const year = c.min_year ? c.min_year === c.max_year ? c.min_year :
    c.max_year ? c.min_year + "–" + c.max_year : c.min_year + "+" : c.max_year ? "Through " + c.max_year : "";
  return [year, c.make, c.model, c.trim].filter(Boolean).join(" ");
}

export function choicesLabel(f: Filters) {
  const name = f.choices.map(choiceLabel).join(" or ") || f.body || "All vehicles";
  return [f.condition === "any" ? "" : conditionName[f.condition], name === "All vehicles" && f.condition !== "any" ? "vehicles" : name]
    .filter(Boolean).join(" ");
}

export function budgetLabel(f: Filters) {
  return f.price_limit ? (f.under_price ? "Under " : "Up to ") + money(f.price_limit) +
    (f.price_basis === "otd" ? " out the door" : " advertised") : "No price limit";
}

export function referenceLabel(f: Pick<Filters, "reference" | "reference_kind">) {
  if (!f.reference) return "";
  return (requestedField(f) === "vin" ? "VIN " : "Stock ") + f.reference;
}

export function searchSummary(f: Filters) {
  return [
    choicesLabel(f), f.choices.length && f.body, referenceLabel(f),
    (f.under_radius ? "Under " : "Within ") + f.radius + " mi of " + f.zip_code, budgetLabel(f),
    f.max_mileage !== null && f.max_mileage.toLocaleString() + " mi max on odometer",
    ...f.required.map((x) => x + " required"), ...f.avoided.map((x) => "No " + x),
    ...f.preferred.map((x) => x + " preferred"), f.exterior && f.exterior + " exterior",
    f.avoid_interior && "No " + f.avoid_interior + " interior",
  ].filter(Boolean).join(" · ");
}
