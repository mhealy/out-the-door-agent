export const apiBase = (import.meta.env.VITE_PUBLIC_API_URL || "/api").replace(/\/$/, "");

export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // Use a literal build-time check so Vite omits the worker chunk from the server edition.
  if (import.meta.env.MODE === "portable") {
    const { localRequest } = await import("./portable");
    return localRequest<T>(path, body, signal);
  }
  const timeout = AbortSignal.timeout(path === "/buyer/read" ? 95_000 : 18_000);
  const response = await fetch(apiBase + path, {
    ...(body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch((reason) => {
    if (signal?.aborted) throw reason;
    throw new Error(timeout.aborted
      ? "The request timed out. Your entry is still here."
      : "Can’t reach OutTheDoor. Check the connection and try again.");
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || value === null) {
    const detail = value?.detail;
    const error = Array.isArray(detail) ? detail[0]?.msg : detail?.message;
    throw new Error(typeof error === "string" ? error.replace(/^Value error, /, "")
      : path === "/buyer/read" ? "No reply from the quote reader. Your text is still here."
      : "Unable to load these details. Try again in a moment.");
  }
  return value as T;
}
