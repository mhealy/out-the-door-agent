import type { Part } from "./orderGrouping";
import { money } from "./ui";
import "./orderSubtotal.css";

export function OrderSubtotal({ parts, amount }: { parts: Part[]; amount: string }) {
  return <dl className="order-subtotal screen-only" aria-label="Itemized on the order">
    {parts.map(({ name, amount }) => <div key={name}>
      <dt>{name}</dt><dd>{money(amount, true)}</dd>
    </div>)}
    <div><dt>Order subtotal</dt><dd>{money(amount, true)}</dd></div>
  </dl>;
}
