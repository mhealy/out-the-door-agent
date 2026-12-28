import { renderToStaticMarkup } from "react-dom/server";
import { parseExample } from "../src/garage/model";
import { exampleOrders, readExampleOrder } from "../src/garage/orderExample";
import { readReport } from "../src/garage/review";
import { SampleComparison } from "../src/garage/SampleComparison";
import { money } from "../src/garage/ui";
import { prepareSheet } from "../src/garage/visit";

type Assets = { mark: string; style: string; notices: string };
type Snapshot = { example: unknown; report: unknown };

export function handout(snapshot: Snapshot, assets: Assets) {
  const plan = parseExample(snapshot.example);
  const report = readReport(snapshot.report, plan.listings.map(item => item.offer), plan.budget);
  const index = plan.listings.findIndex(item => item.offer.id === "baytown-blue");
  const car = plan.listings[index];
  const sheet = car && prepareSheet({ ...car, check: report.results[index] }, report.as_of, true);
  const quote = car?.offer.quote?.source;
  if (!sheet || !quote) throw new Error("A reviewed example quote is required.");
  const variants = (["first", "second"] as const).map((version, i) => {
    const source = exampleOrders[version];
    const result = readExampleOrder(sheet, source);
    if (!result || result.kind !== (i ? "split" : "swap")) throw new Error("Recheck both sample orders.");
    const letter = i ? "B" : "A";
    return <section className="variant" key={letter} aria-label={"Order " + letter}>
      <h2 className="printed">Order {letter}</h2>
      <SampleComparison result={result} letter={letter} quote={quote} source={source}/>
    </section>;
  });

  return renderToStaticMarkup(<html lang="en">
    <head>
      <meta charSet="utf-8"/>
      <meta httpEquiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <title>OutTheDoor · Two orders, one price</title>
      <link rel="icon" href={assets.mark}/>
      <style>{assets.style}</style>
    </head>
    <body>
      <main className="sample-order">
        <header><img alt="" src={assets.mark} width={29} height={29}/>OutTheDoor<span>Sample</span></header>
        <p className="vehicle">{sheet.vehicle} · {sheet.dealer}</p>
        <h1>Two orders. One price.</h1>
        <p>Both orders match the <strong>{money(sheet.total)}</strong> quote. Would you ask the same questions about each?</p>
        <fieldset>
          <legend>Compare the two orders</legend>
          <input id="order-a" type="radio" name="order" defaultChecked/>
          <input id="order-b" type="radio" name="order"/>
          <div className="switch">
            <label htmlFor="order-a">Order A</label><label htmlFor="order-b">Order B</label>
          </div>
          {variants}
        </fieldset>
        <footer>Fictional example · Works offline<br/>Use the full OutTheDoor app to check your own paperwork.</footer>
      </main>
      <template id="licenses">{assets.notices}</template>
    </body>
  </html>);
}
