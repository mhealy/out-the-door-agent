import {
  bodies, colors, emptyChoice, featurePriority, features, initialSearch, setPriority, toDraft,
  type FilterDraft, type Priority,
} from "./filters";

// Quick-fill vocabulary only. Manual vehicle fields accept any make, model or
// trim. A partial interpretation is never merged into the buyer's filters.
export const models: Record<string, string[]> = {
  Alder: ["Cove", "Mesa"], Briar: ["Coast"], Vale: ["Tide", "Atlas"],
  Toyota: ["RAV4", "RAV4 Hybrid", "Highlander", "Highlander Hybrid", "Camry", "Corolla", "Tacoma", "Sienna", "4Runner", "Prius"],
  Honda: ["CR-V", "CR-V Hybrid", "Civic", "Accord", "Odyssey", "Pilot", "HR-V"],
  Hyundai: ["Tucson", "Tucson Hybrid", "Santa Fe", "Santa Fe Hybrid", "Palisade", "Elantra", "Ioniq 5"],
  Kia: ["Sportage", "Sportage Hybrid", "Sorento", "Telluride", "Carnival", "EV6", "EV9"],
  Ford: ["F-150", "Ranger", "Bronco", "Bronco Sport", "Escape", "Explorer", "Maverick", "Mustang Mach-E"],
  Subaru: ["Outback", "Crosstrek", "Forester", "Ascent"], Mazda: ["CX-5", "CX-50", "CX-90", "CX-30"],
  Chevrolet: ["Silverado", "Equinox", "Bolt", "Tahoe"], Nissan: ["Rogue", "Sentra", "Altima", "Pathfinder"],
  Jeep: ["Wrangler", "Grand Cherokee", "Compass"], Tesla: ["Model Y", "Model 3", "Model S", "Model X"],
  Volkswagen: ["Atlas", "Tiguan", "ID.4"], Lexus: ["RX", "NX", "ES", "GX"], Ram: ["1500", "2500"],
};
const trims = [
  "Touring", "Sport Touring", "Sport", "Limited", "SEL", "SEL Convenience", "Blue", "Trail", "Family", "Base", "Plus",
  "SE", "LE", "XLE", "XSE", "XLE Premium", "Platinum", "Premium", "EX", "EX-L", "LX", "Lariat", "XLT", "LT", "XRT", "N Line",
];
const featureAliases: Record<string, string> = {
  "all-wheel drive": "AWD", "all wheel drive": "AWD", "four wheel drive": "4WD", "4x4": "4WD",
  "3rd row": "Third row", "third row seating": "Third row", carplay: "Apple CarPlay",
};

function prefix(words: string, values: string[]) {
  return [...values].sort((a, b) => b.length - a.length).find((value) =>
    words.startsWith(value.toLowerCase()) && /^(?:$|[\s,;.])/.test(words.slice(value.length)));
}

function thousands(value: string, k?: string) {
  if (!k) return value;
  const [whole, decimal = ""] = value.split(".");
  return String(Number(whole + decimal.padEnd(3, "0")));
}

function vehicle(words: string) {
  const year = /^(19\d{2}|20\d{2})\s+/.exec(words);
  let rest = words.slice(year?.[0].length ?? 0);
  const make = prefix(rest, Object.keys(models));
  if (!make) return null;
  rest = rest.slice(make.length).trimStart();
  const model = prefix(rest, models[make]);
  if (!model) throw new Error("Enter that make and model in the vehicle filters.");
  rest = rest.slice(model.length).trimStart();
  const trim = /^blue exterior\b/.test(rest) ? "" : prefix(rest, trims) ?? "";
  rest = rest.slice(trim.length).trimStart();
  return { choice: { ...emptyChoice, make, model, trim, min_year: year?.[1] ?? "", max_year: year?.[1] ?? "" }, rest };
}

export const missingBasis = "Choose whether this limit means the ad price or the out-the-door total.";

export function parseSentence(input: string, current: FilterDraft, basis?: "ad" | "otd"): FilterDraft {
  if (!input.trim()) throw new Error("Describe a vehicle or a filter.");
  if (input.length > 500) throw new Error("Use a shorter description, up to 500 characters.");
  if (/\b(?:monthly|per month|mo)\b|\/month/i.test(input)) throw new Error("A monthly payment depends on loan terms. Use an ad price or an out-the-door limit.");
  if (/\b(?:minutes?|mins?|hours?)\b/i.test(input)) throw new Error("Choose a radius in miles. Driving time varies.");
  let words = input.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\s+/g, " ").trim();
  let draft = {
    ...toDraft(initialSearch(current.source, false)), radius: current.radius, zip_code: current.zip_code,
    under_radius: current.under_radius, pages: current.pages,
  };
  const seen = new Set<string>();
  function once(field: string) {
    if (seen.has(field)) throw new Error("Use one " + field + " in the filters.");
    seen.add(field);
  }
  let priority: Priority = "required";
  while (words) {
    let found: RegExpExecArray | null;
    if ((found = /^(?:,|;|\.$)\s*/.exec(words))) {
      priority = "required";
    } else if ((found = /^(new|used|cpo|certified pre[- ]owned)\b/.exec(words))) {
      once("condition");
      draft.condition = found[1] === "new" ? "new" : found[1] === "used" ? "used" : "cpo";
    } else if ((found = /^(under|up to|at most) \$?(\d{1,8}(?:\.\d{1,2})?)(k)?\s*(?:miles? )?on the odometer\b/.exec(words))) {
      once("mileage limit");
      const count = Number(thousands(found[2], found[3]));
      if (!Number.isInteger(count)) throw new Error("Enter a whole number of miles.");
      draft.max_mileage = String(count - (found[1] === "under" ? 1 : 0));
    } else if ((found = /^(within|under|up to) (\d+) (?:miles?|mi)\b(?: (?:of|from) (\d{5})\b)?/.exec(words))) {
      once("radius");
      if (Number(found[2]) < 1 || Number(found[2]) > 500) throw new Error("Choose a radius between 1 and 500 miles.");
      draft.radius = found[2];
      draft.under_radius = found[1] === "under";
      if (found[3]) {
        once("ZIP");
        draft.zip_code = found[3];
      }
    } else if ((found = /^(?:near|zip) (\d{5})\b/.exec(words))) {
      once("ZIP");
      draft.zip_code = found[1];
    } else if ((found = /^(under|up to|at most|below|less than) \$?(\d{1,8}(?:\.\d{1,2})?)(k)?\b(?: (out[- ]the[- ]door|otd|advertised(?: price)?|ad price|list price)\b)?/.exec(words))) {
      once("price limit");
      if (!found[4] && !basis) {
        if (/^\d{1,3},\d+\b/.test(words.slice(words.indexOf(found[2])))) throw new Error("Check the amount in the price filter.");
        throw new Error(missingBasis);
      }
      draft.price_limit = thousands(found[2], found[3]);
      draft.price_basis = found[4] ? found[4].startsWith("o") ? "otd" : "ad" : basis!;
      draft.under_price = ["under", "below", "less than"].includes(found[1]);
    } else if ((found = /^(stock|vin)\s*#?([a-z0-9][a-z0-9./_-]{0,39})(?=[\s,;]|$)/.exec(words))) {
      once("vehicle reference");
      if (found[1] === "vin" && !/^[a-hj-npr-z0-9]{17}$/.test(found[2])) throw new Error("Check the full 17-character VIN.");
      draft.reference = found[2].toUpperCase();
      draft.reference_kind = found[1] === "vin" ? "vin" : "stock";
    } else {
      const first = vehicle(words);
      if (first) {
        once("set of vehicle choices");
        draft.choices.push(first.choice);
        words = first.rest;
        while (words.startsWith("or ")) {
          const next = vehicle(words.slice(3));
          if (!next || draft.choices.length === 3) throw new Error("Use up to three full make and model choices in the filters.");
          draft.choices.push(next.choice);
          words = next.rest;
        }
        continue;
      }
      const body = prefix(words, bodies);
      if (body) {
        once("body style");
        draft.body = body;
        words = words.slice(body.length).trimStart();
        continue;
      }
      const color = /^(no )?([a-z]+) (interior|exterior)\b/.exec(words);
      if (color) {
        const colorName = colors.find((x) => x.toLowerCase() === (color[2] === "grey" ? "gray" : color[2]));
        if (!colorName || (color[1] ? color[3] !== "interior" : color[3] !== "exterior")) throw new Error("Check your color filters.");
        once(color[3]);
        if (color[1]) draft.avoid_interior = colorName;
        else draft.exterior = colorName;
        words = words.slice(color[0].length).trimStart();
        continue;
      }
      const label = /^(?:and )?(?:(prefer|must have|with|require|avoid|no|without) )?(?:a |an )?/.exec(words)!;
      const token = prefix(words.slice(label[0].length), [...features, ...Object.keys(featureAliases)]);
      if (!token) throw new Error("Some details weren’t recognized. Try the vehicle, trim or equipment filters.");
      if (label[1]) priority = label[1] === "prefer" ? "preferred" : ["avoid", "no", "without"].includes(label[1]) ? "avoided" : "required";
      const name = featureAliases[token] ?? token;
      if (featurePriority(draft, name) !== "none") throw new Error("Pick one priority for each feature.");
      draft = setPriority(draft, name, priority);
      words = words.slice(label[0].length + token.length).trimStart();
      seen.add("equipment");
      continue;
    }
    words = words.slice(found[0].length).trimStart();
  }
  if (!seen.size) throw new Error("Type at least one filter.");
  return draft;
}
