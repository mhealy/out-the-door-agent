import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { App } from "./App";
import { markUrl, portable } from "./garage/edition";
import "@fontsource-variable/dm-sans/index.css";
import "./garage/base.css";
import "./garage/overview.css";
import "./garage/forms.css";
import "./garage/contact.css";
import "./garage/pages.css";

// IndexedDB and a local FastAPI server can both work when the browser
// reports no internet connection. Let each request report its own failure.
const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: "always" }, mutations: { networkMode: "always" } },
});

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <main className="frame load-failure">
      <img src={markUrl} width={46} alt="" />
      <h1>We couldn’t open this view</h1>
      <p>{portable ? "Reloading starts an empty garage. Reopen a downloaded backup from My garage." :
        "Reload to try again. Keep this browser’s site data to preserve saved purchases."}</p>
      <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
      {!portable && <a className="text-btn" href="/">Go to overview</a>}
    </main>;
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary><App /></ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
