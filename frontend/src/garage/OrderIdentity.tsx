import { ReferenceMismatch } from "./ReferenceMismatch";
import { orderReference } from "./visit";

export type OrderIdChoice = "" | "use" | "manual";

export function OrderIdentity({ quoted, ids, incomplete, choice, onChoose }: {
  quoted: string; ids: string[]; incomplete: boolean; choice: OrderIdChoice; onChoose?: (value: OrderIdChoice) => void;
}) {
  if (incomplete) return <p className="example-note">
    A VIN looks incomplete. Check all 17 characters on the paper and enter the ID yourself after applying the amounts.
  </p>;
  if (!ids.length) return null;
  if (ids.length > 1) return <p className="example-note">
    More than one vehicle ID in the text. Check the paper and enter the matching type of ID yourself after applying the amounts.
  </p>;

  const different = orderReference(quoted, ids[0]) === "different";
  if (!onChoose) return different ? <ReferenceMismatch quoted={quoted} supplied={ids[0]}/> : null;
  return <div className="order-identity">
    {different && <ReferenceMismatch quoted={quoted} supplied={ids[0]}/>}
    <fieldset>
      <legend>Check the vehicle ID</legend>
      <p className="hint">Compare the original paper to the car. Check stock against stock or VIN against VIN.</p>
      <label><input type="radio" name="order-id" checked={choice === "use"} onChange={() => onChoose("use")}/>
        <span>Use order ID <strong>{ids[0]}</strong></span>
      </label>
      <label><input type="radio" name="order-id" checked={choice === "manual"} onChange={() => onChoose("manual")}/>
        I’ll enter the ID myself
      </label>
    </fieldset>
  </div>;
}
