import { ChevronDown } from "lucide-react";
import { money } from "./ui";
import type { WrittenLines } from "./writtenLines";
import "./writtenRows.css";

const roles = {
  price: "Price", charge: "Added", credit: "Subtracted", total: "Printed total",
  list: "Starting price", discount: "Already in selling price", subtotal: "Subtotal checked",
};

function location({ number, text }: WrittenLines["lines"][number]) {
  const last = number + text.split("\n").length - 1;
  return last === number ? "Line " + number : "Lines " + number + "–" + last;
}

export function WrittenRows({ data }: { data?: WrittenLines | null }) {
  if (!data) return null;
  const gap = Number(data.difference);
  return <section className={"written-rows" + (gap ? " has-gap" : "")} aria-label="Written line check">
    <h4>{gap ? money(Math.abs(gap)) + " difference" : "Printed rows add up"}</h4>
    <dl>
      <div><dt>Sum of items</dt><dd>{money(data.sum)}</dd></div>
      <div><dt>Printed total</dt><dd>{money(data.printed)}</dd></div>
    </dl>
    <p>{gap ? "Confirm which items count toward the total." : "Check which charges are required and whether estimates can change."}
      {" "}This calculation alone can’t confirm a cash price.</p>
    <details>
      <summary>Show {data.lines.length} written rows <ChevronDown size={16}/></summary>
      {data.lines.some((item) => item.kind === "discount") && <p>
        The starting price less the discounts matches the selling price. Each discount counts once.
      </p>}
      <ol>
        {data.lines.map((item) => <li key={item.number}>
          <small>{location(item)} · {roles[item.kind]}</small>
          <span>{item.text}</span>
        </li>)}
      </ol>
    </details>
  </section>;
}
