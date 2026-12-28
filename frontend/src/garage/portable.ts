import workerCode from "../../portable/engine.mjs?raw";

type Pending = { finish: (reply: { data?: unknown; error?: string }) => void };
const pending = new Map<number, Pending>();
let worker: Worker | null = null;
let nextId = 0;

function reset() {
  worker?.terminate();
  worker = null;
  for (const job of pending.values()) {
    job.finish({ error: "Couldn’t run the offline checks. Retry in a current browser with WebAssembly enabled." });
  }
}

function engine() {
  if (worker) return worker;
  const source = URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }));
  try {
    // Chromium can reject a blob module worker from file: before any code runs.
    // Start a classic worker. The engine imports its two bundled modules itself.
    const instance = new Worker(source);
    instance.onmessage = ({ data }) => {
      if (worker !== instance) return;
      if (data.failure) reset();
      else pending.get(data.id)?.finish(data);
    };
    instance.onerror = instance.onmessageerror = () => {
      if (worker === instance) reset();
    };
    const assets = document.getElementById("otd-engine")!.textContent!;
    instance.postMessage({ init: JSON.parse(assets) });
    worker = instance;
    return instance;
  } finally {
    URL.revokeObjectURL(source);
  }
}

export async function localRequest<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (path === "/capabilities") return { demo_mode: "sample", ai_available: false } as T;
  if (path === "/buyer/example") return JSON.parse(document.getElementById("otd-example")!.textContent!);
  const request = { id: ++nextId, path, body: JSON.stringify(body) };
  const runtime = engine();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(reset, 45_000);
    const cleanup = () => {
      pending.delete(request.id);
      clearTimeout(timeout);
      signal?.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      cleanup();
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", cancel, { once: true });
    pending.set(request.id, {
      finish(reply) {
        cleanup();
        if (reply.error) reject(new Error(reply.error));
        else resolve(reply.data as T);
      },
    });
    runtime.postMessage(request);
  });
}
