import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { RouterProvider } from "react-router";
import { AppFailure, createAppRouter } from "./App";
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
    if (this.state.failed) return <AppFailure/>;
    return this.props.children;
  }
}

const router = createAppRouter();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary><RouterProvider router={router} /></ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
