// Dedicated worker for the standalone HTML. The only executable inputs are
// first-party source files and pinned runtime modules supplied at build time.
"use strict";

const root = "https://outthedoor.invalid/";

function bytes(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const binary = atob(text);
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) result[i] = binary.charCodeAt(i);
  return result;
}

function decompress(text) {
  const content = new Blob([bytes(text)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(content).blob();
}

async function moduleFrom(text) {
  const url = URL.createObjectURL(new Blob([await decompress(text)], { type: "text/javascript" }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function start({ files, lock, sources }) {
  // Pyodide reads its stdlib, WASM and wheels by URL. Satisfy only those
  // exact names from memory. This worker never delegates to a network fetch.
  self.fetch = async (resource) => {
    const path = typeof resource === "string" ? resource : resource.url ?? resource.href;
    const key = path.slice(root.length);
    if (!path.startsWith(root) || !Object.hasOwn(files, key)) throw new Error("Unknown asset");
    if (key === "pyodide.asm.wasm") {
      return new Response(await decompress(files[key]), { headers: { "Content-Type": "application/wasm" } });
    }
    return new Response(bytes(files[key]));
  };

  const [{ loadPyodide }, { default: createPyodideModule }] = await Promise.all([
    moduleFrom(files["pyodide.mjs"]), moduleFrom(files["pyodide.asm.mjs"]),
  ]);
  const python = await loadPyodide({
    createPyodideModule, lockFileContents: lock, indexURL: root, packageBaseUrl: root,
  });
  await python.loadPackage("pydantic", { messageCallback: () => {} });
  for (const [path, contents] of Object.entries(sources)) {
    python.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
    python.FS.writeFile(path, contents);
  }
  // Only the fixed adapter is evaluated. Dealer text crosses as a string
  // argument, never as part of a Python program or a filesystem path.
  return python.runPython("from app.portable import dispatch\ndispatch");
}

let ready;
self.onmessage = async ({ data }) => {
  if (data.init) {
    ready = start(data.init);
    ready.catch(() => self.postMessage({ failure: true }));
    return;
  }
  const { id, path, body } = data;
  try {
    const dispatch = await ready;
    self.postMessage({ id, ...JSON.parse(dispatch(path, body)) });
  } catch {
    self.postMessage({ id, error: "The offline check failed. Review the inputs and retry." });
  }
};
