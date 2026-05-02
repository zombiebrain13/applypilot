function hasPlaceholderFragment(value: string) {
  const normalized = value.toLowerCase();

  return [
    "your-",
    "xxxxx",
    "placeholder",
    "example.com",
    "your-project",
    "project_id",
    "sk-your",
    "sb_publishable_xxxxx",
    "rzp_test_placeholder"
  ].some((fragment) => normalized.includes(fragment));
}

export function isConfiguredEnvValue(value: string | undefined | null) {
  if (!value) return false;

  const trimmed = value.trim();

  if (!trimmed) return false;
  if (hasPlaceholderFragment(trimmed)) return false;

  return true;
}

export function isValidUrlLike(value: string | undefined | null) {
  if (!isConfiguredEnvValue(value)) return false;

  try {
    new URL(value as string);
    return true;
  } catch {
    return false;
  }
}
