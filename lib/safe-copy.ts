export type SafeCopyResult =
  | { status: "copied" }
  | { status: "manual"; text: string };

function withTimeout<T>(promise: Promise<T>, timeoutMs = 450) {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("Clipboard timed out")), timeoutMs))
  ]);
}

export async function safeCopyText(text: string): Promise<SafeCopyResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { status: "manual", text };
  }

  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await withTimeout(navigator.clipboard.writeText(text));
      return { status: "copied" };
    } catch {
      // Browser denied clipboard access. Fall through to textarea fallback.
    }
  }

  const textarea = document.createElement("textarea");

  try {
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    if (document.execCommand("copy")) {
      return { status: "copied" };
    }
  } catch {
    // Manual copy UI handles the final fallback.
  } finally {
    textarea.remove();
  }

  return { status: "manual", text };
}
