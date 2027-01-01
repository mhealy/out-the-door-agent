import { useRef, useState } from "react";
import { $ZodError as ZodError } from "zod/v4/core";

export function useMailTask() {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(work: () => Promise<unknown>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try { await work(); }
    catch (e) {
      setError(e instanceof ZodError ? "Check the address, stock number and message length."
        : e instanceof DOMException ? "This browser couldn’t save your changes. Keep a backup and check site storage."
        : e instanceof Error ? e.message : "Couldn’t complete this step. Check your saved purchase.");
    } finally {
      setBusy(false);
      active.current = false;
    }
  }
  return { run, busy, error, setError };
}
