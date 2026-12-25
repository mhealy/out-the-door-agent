import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { App } from "./App";
import "@fontsource-variable/dm-sans/index.css";
import "./garage/base.css";
import "./styles.css";
import "./agent.css";
import "./garage/overview.css";
import "./garage/forms.css";
import "./garage/pages.css";

const queryClient = new QueryClient();

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <main className="frame load-failure">
      <img src="/mark.svg" width={46} alt="" />
      <h1>We couldn’t open this view</h1>
      <p>Reload to try again. Keep this browser’s site data to preserve saved purchases.</p>
      <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
      <a className="text-btn" href="/">Go to overview</a>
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
