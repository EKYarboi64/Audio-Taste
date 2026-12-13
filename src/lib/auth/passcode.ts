import { createHash, timingSafeEqual } from "node:crypto";

// TEMPORARY: shared-passcode sign-in. Remove this file (and its callers) once it's no longer needed.

/** Shorter passcodes are treated as unset: there's no store to rate-limit guesses against. */
export const MIN_PASSCODE_LENGTH = 16;

type Env = Record<string, string | undefined>;

/**
 * The passcode, or null when the option is off: PASSCODE unset or too short, or
 * PASSCODE_EXPIRES (ISO date) unparseable or already past.
 */
export function passcodeConfig(env: Env = process.env, now: Date = new Date()): { passcode: string } | null {
  const passcode = env.PASSCODE?.trim();
  if (!passcode || passcode.length < MIN_PASSCODE_LENGTH) return null;

  const expires = env.PASSCODE_EXPIRES?.trim();
  if (expires) {
    const at = Date.parse(expires);
    if (Number.isNaN(at) || at <= now.getTime()) return null;
  }
  return { passcode };
}

/** Constant-time comparison (hashing first makes the lengths equal). */
export function passcodeMatches(input: string, expected: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(input), digest(expected));
}
