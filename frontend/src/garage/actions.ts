import { useRef, useState } from "react";
import { $ZodError as ZodError } from "zod/v4/core";
import type { Plan } from "./model";
import { ConflictError } from "./library";
import type { RestoreOrigin } from "./tabLibrary";

export type CommitOptions = { addFirst?: boolean; restore?: RestoreOrigin };
export type Commit = (input: Plan, message: string, options?: CommitOptions) => Promise<void>;

export function useAction() {
  const [pending, setPending] = useState(false);
  const active = useRef(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setError("");
    setPending(true);
    try { await action(); }
    catch (error) {
      if (error instanceof ConflictError) setError(error.message);
      else if (error instanceof ZodError) setError("Check the highlighted fields and the amounts in this purchase.");
      else if (error instanceof DOMException && error.name === "QuotaExceededError")
        setError("This browser is out of storage. Export a backup before clearing any site data.");
      else setError("Couldn’t save in this browser. Check site storage and try again.");
    } finally {
      active.current = false;
      setPending(false);
    }
  };
  return { pending, error, setError, run };
}
