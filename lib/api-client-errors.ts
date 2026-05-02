export const RATE_LIMIT_UI_MESSAGE = "You’re doing that too fast. Please wait a moment.";

export function getApiErrorMessage(response: Response, payload: unknown, fallback: string) {
  if (response.status === 429) return RATE_LIMIT_UI_MESSAGE;

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const message = record.error || record.message;
    if (typeof message === "string" && message.trim()) return message;
  }

  return fallback;
}
