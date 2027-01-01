// This is a build-time choice. The hosted bundle never loads the Python runtime.
export const portable = import.meta.env.MODE === "portable";
export const markUrl = portable ? document.querySelector<HTMLLinkElement>("link[rel=icon]")!.href : "/mark.svg";
