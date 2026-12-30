import { createElement, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Modal, Pending } from "./ui";

type Exit = { label: string; back: () => void; dialog?: boolean; dirty?: boolean };

function Opening({ name, exit, failed, retry }: {
  name: string; exit?: Exit; failed: boolean; retry: () => void;
}) {
  const title = failed ? "Couldn’t open " + name : "Opening " + name + "…";
  const status = failed ? <div role="alert" className="stack">
    <p>This part of the app didn’t load. Check your connection and try again.</p>
    <p className="hint">Keep this tab open. Reloading can erase temporary checks and inbox messages.</p>
  </div> : <Pending>Waiting for the screen to load…</Pending>;
  const buttons = <>
    {exit ? <button type="button" className="btn ghost push-left" onClick={exit.back}>
      <ArrowLeft/>{exit.label}
    </button> : <Link to="/" className="btn ghost">Back to garage</Link>}
    {failed && <button type="button" className="btn primary" onClick={retry}><RefreshCw/>Try again</button>}
  </>;
  if (exit?.dialog) return <Modal title={title} onClose={exit.back} dirty={exit.dirty}>
    <div className="modal-body">{status}</div>
    <footer className="modal-actions">{buttons}</footer>
  </Modal>;
  if (!failed) return <Pending>{title}</Pending>;
  return <section className="card pause stack">
    <h1>{title}</h1>
    {status}
    <div className="button-line">{buttons}</div>
  </section>;
}

// Cache only code, never props or customer data. A rejected lazy() import
// would otherwise reach the router boundary and unmount the whole garage.
// Errors thrown by the loaded component still reach that boundary.
export function onDemand<P extends object>(name: string, load: () => Promise<{ default: ComponentType<P> }>) {
  return function OnDemand({ exit, ...props }: P & { exit?: Exit }) {
    const screen = useQuery({
      queryKey: ["screen", name],
      queryFn: load,
      staleTime: Infinity, gcTime: Infinity, retry: false, networkMode: "always",
      refetchOnWindowFocus: false, refetchOnReconnect: false, structuralSharing: false,
    });
    if (screen.data) return createElement(screen.data.default, props as P);
    return <Opening name={name} exit={exit} failed={screen.isError && !screen.isFetching}
      retry={() => void screen.refetch()}/>;
  };
}
