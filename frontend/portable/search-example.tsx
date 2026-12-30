import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { candidateSchema, type Candidate } from "../src/search/api";
import { CarArt } from "../src/search/CarArt";
import { money } from "../src/garage/ui";
import { cents } from "../src/garage/model";

const cases = z.array(z.object({
  keys: z.tuple([z.enum(["ad", "otd"]), z.enum(["required", "preferred"]), z.enum(["near", "far"])]),
  cars: z.array(z.object({ row: candidateSchema, question: z.string().nullable() })).length(4),
})).length(8);
const axes = [
  ["Price limit", "price", ["ad", "Ad price"], ["otd", "Out the door"]],
  ["Heated seats", "priority", ["required", "Required"], ["preferred", "Preferred"]],
  ["Radius", "distance", ["near", "25 miles"], ["far", "30 miles"]],
] as const;
const badge = { match: "Match", check: "Needs proof", outside: "Ruled out" };

function explanation(row: Candidate) {
  if (row.conflicts.length || row.missing.length) return [...row.conflicts, ...row.missing].join(" ");
  return row.ad.features.includes("Heated seats") ? "Heated seats listed." : "Heated seats unconfirmed. You marked them preferred.";
}

// Group identical text. The browser only has to toggle visibility, even
// offline with JavaScript completely disabled.
function variants(items: (string | null)[]) {
  return [...new Set(items)].filter((s): s is string => !!s).map((text) => ({
    text, classes: "case " + items.flatMap((v, i) => v === text ? ["c" + i] : []).join(" "),
  }));
}

export function searchExample(input: unknown, assets: { mark: string; style: string; notices: string }) {
  const examples = cases.parse(input);
  const rules = examples.map(({ keys }, i) => "main" + keys.map((key) => ":has(#" + key + ":checked)").join("") +
    " .c" + i + "{display:block}").join("\n");
  return renderToStaticMarkup(<html lang="en">
    <head>
      <meta charSet="utf-8"/>
      <meta httpEquiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <title>OutTheDoor · Four cars near Houston</title>
      <link rel="icon" href={assets.mark}/>
      <style>{assets.style + rules}</style>
    </head>
    <body>
      <main>
        <header><img alt="" src={assets.mark} width={29} height={29}/>OutTheDoor<span>Offline example</span></header>
        <h1>Which car fits $31,000?</h1>
        <p>Four fictional listings for a new 2026 Alder Cove Touring near Houston. Change one choice at a time.</p>
        <div className="controls">
          {axes.map(([title, name, a, b]) => <fieldset key={name}>
            <legend>{title}</legend>
            <div>
              {[a, b].map(([id, label], i) => <label key={id} htmlFor={id}>
                <input type="radio" id={id} name={name} defaultChecked={!i}/>{label}
              </label>)}
            </div>
          </fieldset>)}
        </div>
        <p className="unsupported">Open in a current browser to change the filters. Showing the first example.</p>
        <div role="status">
          {examples.map(({ cars }, i) => {
            const n = cars.filter((x) => x.row.group === "match").length;
            const p = cars.filter((x) => x.row.group === "check").length;
            return <div key={i} className={"case c" + i}>
              <strong>{n === 1 ? "1 match" : n + " matches"}</strong>
              <span>{p} {p === 1 ? "needs" : "need"} proof</span><span>{cars.length - n - p} ruled out</span>
            </div>;
          })}
        </div>
        <div className="results">
          {examples[0].cars.map(({ row: { ad, example_total } }, i) => {
            const list = examples.map((sample) => sample.cars[i]);
            if (list.some((car) => ad.stock !== car.row.ad.stock)) throw new Error("Example car identity changed.");
            return <article key={ad.stock} aria-label={ad.dealer!}>
              <div className="lead">
                <div className="visual"><CarArt ad={ad}/></div>
                <div>
                  {variants(list.map((x) => x.row.group)).map(({ text, classes }) =>
                    <span key={text} className={classes + " " + text}>{badge[text as Candidate["group"]]}</span>)}
                  <h2>{ad.dealer}</h2>
                  <small>{ad.distance_miles} mi · Stock {ad.stock}</small>
                </div>
              </div>
              <dl>
                <div><dt>Ad price</dt><dd>{money(ad.price)}</dd></div>
                <div><dt>Written total</dt><dd>{example_total ? money(example_total) : "Unknown"}</dd></div>
              </dl>
              {ad.price_note && <strong className="condition">{ad.price_note}</strong>}
              {example_total && cents(example_total) > 3100000 && <strong className="over">
                Written total is {money((cents(example_total) - 3100000) / 100)} over the limit.</strong>}
              {variants(list.map((x) => explanation(x.row))).map(({ text, classes }) =>
                <p key={text} className={classes}>{text}</p>)}
              {variants(list.map((x) => x.question)).map(({ text, classes }) =>
                <details key={text} className={classes}>
                  <summary>See the unsent request</summary>
                  <blockquote>{text}</blockquote>
                </details>)}
            </article>;
          })}
        </div>
        <footer>All cars, sellers and written totals are fictional. This preview saves and sends nothing.
          The full app can check a dealer’s written reply and compare reviewed offers.</footer>
      </main>
      <template id="licenses">{assets.notices}</template>
    </body>
  </html>);
}
