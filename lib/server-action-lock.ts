const locks = new Map<string, number>();
const DEFAULT_LOCK_MS = 2 * 60 * 1000;

// In-memory locks are MVP protection only. On Vercel/serverless, replace this
// with a database advisory lock, Supabase RPC, or Redis-backed lock before scale.
export function acquireServerActionLock(key: string, ttlMs = DEFAULT_LOCK_MS) {
  const now = Date.now();
  const existing = locks.get(key);

  if (existing && existing > now) {
    return false;
  }

  locks.set(key, now + ttlMs);
  return true;
}

export function releaseServerActionLock(key: string) {
  locks.delete(key);
}
