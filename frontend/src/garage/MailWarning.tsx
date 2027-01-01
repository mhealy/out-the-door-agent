import type { Incoming } from "./incoming";

export function MailWarning({ warning }: { warning: NonNullable<Incoming["htmlWarning"]> }) {
  return <>
    {warning !== "image" && "Text may be crossed out in the original. Those markings are missing here. "}
    {warning !== "struck" && "A picture may contain prices or conditions. Pictures aren’t loaded. "}
  </>;
}
