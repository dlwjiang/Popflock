import type { UserPlan, UserProfileRecord } from "./types";

export const FREE_AI_CALLS_PER_FLOCK = 10;
export const FREE_MAX_TTL_HOURS = 24;
export const PRO_MAX_TTL_HOURS = 720;

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing"]);

/**
 * Determines whether a user profile currently holds active Pro entitlements.
 * Grants Pro when `plan === "pro"` and either:
 * - subscriptionStatus is "active" or "trialing" (or unset for manually granted Pro rows), AND
 * - currentPeriodEnd (if set) has not expired with a 1-hour webhook grace buffer.
 */
export function isProfilePro(
  profile: Pick<UserProfileRecord, "plan" | "subscriptionStatus" | "currentPeriodEnd"> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!profile || profile.plan !== "pro") return false;
  if (
    profile.subscriptionStatus &&
    !ACTIVE_SUBSCRIPTION_STATUSES.has(profile.subscriptionStatus)
  ) {
    return false;
  }
  if (profile.currentPeriodEnd) {
    const endMs = Date.parse(profile.currentPeriodEnd);
    const GRACE_MS = 60 * 60 * 1000;
    if (Number.isFinite(endMs) && endMs + GRACE_MS < nowMs) {
      return false;
    }
  }
  return true;
}

export function getEffectivePlan(
  profile: Pick<UserProfileRecord, "plan" | "subscriptionStatus" | "currentPeriodEnd"> | null | undefined,
  nowMs = Date.now()
): UserPlan {
  return isProfilePro(profile, nowMs) ? "pro" : "free";
}
