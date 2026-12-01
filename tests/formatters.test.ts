import { describe, expect, it } from "vitest";
import { formatFreezeCountdown, formatTimeRemaining } from "@/lib/formatters";
import { PERMANENT_EXPIRES_AT } from "@/lib/plans";

describe("formatFreezeCountdown", () => {
  const baseMs = Date.parse("2026-11-30T12:00:00.000Z");

  it("formats multi-day durations in English and Chinese", () => {
    const expiresAt = new Date(
      baseMs + (2 * 86_400 + 5 * 3_600 + 4 * 60 + 9) * 1000
    ).toISOString();

    const en = formatFreezeCountdown(expiresAt, baseMs, "en");
    expect(en.formatted).toBe("2d 05:04:09");
    expect(en.days).toBe(2);
    expect(en.hours).toBe(5);
    expect(en.minutes).toBe(4);
    expect(en.seconds).toBe(9);
    expect(en.isExpired).toBe(false);
    expect(en.isUrgent).toBe(false);
    expect(en.isCritical).toBe(false);

    const zh = formatFreezeCountdown(expiresAt, baseMs, "zh");
    expect(zh.formatted).toBe("2天 05:04:09");
  });

  it("formats sub-24h durations as HH:MM:SS without day prefix", () => {
    const expiresAt = new Date(
      baseMs + (23 * 3_600 + 59 * 60 + 5) * 1000
    ).toISOString();

    const result = formatFreezeCountdown(expiresAt, baseMs, "en");
    expect(result.formatted).toBe("23:59:05");
    expect(result.days).toBe(0);
    expect(result.isUrgent).toBe(false);
    expect(result.isCritical).toBe(false);
  });

  it("marks durations under 1 hour as urgent and formats as MM:SS", () => {
    const expiresAt = new Date(baseMs + (42 * 60 + 7) * 1000).toISOString();

    const result = formatFreezeCountdown(expiresAt, baseMs, "en");
    expect(result.formatted).toBe("42:07");
    expect(result.isUrgent).toBe(true);
    expect(result.isCritical).toBe(false);
    expect(result.isExpired).toBe(false);
  });

  it("marks durations under 10 minutes as both urgent and critical", () => {
    const expiresAt = new Date(baseMs + (4 * 60 + 51) * 1000).toISOString();

    const result = formatFreezeCountdown(expiresAt, baseMs, "en");
    expect(result.formatted).toBe("04:51");
    expect(result.isUrgent).toBe(true);
    expect(result.isCritical).toBe(true);
    expect(result.isExpired).toBe(false);
  });

  it("rounds sub-second positive remainders up to 00:01 instead of premature 00:00", () => {
    const expiresAt = new Date(baseMs + 350).toISOString();

    const result = formatFreezeCountdown(expiresAt, baseMs, "en");
    expect(result.formatted).toBe("00:01");
    expect(result.totalSeconds).toBe(1);
    expect(result.isExpired).toBe(false);
    expect(result.isCritical).toBe(true);
  });

  it("handles zero, past, and invalid timestamps as expired", () => {
    const atZero = formatFreezeCountdown(new Date(baseMs).toISOString(), baseMs);
    expect(atZero.formatted).toBe("00:00");
    expect(atZero.isExpired).toBe(true);
    expect(atZero.isUrgent).toBe(false);
    expect(atZero.isCritical).toBe(false);

    const inPast = formatFreezeCountdown(new Date(baseMs - 5_000).toISOString(), baseMs);
    expect(inPast.formatted).toBe("00:00");
    expect(inPast.isExpired).toBe(true);

    const invalid = formatFreezeCountdown("not-a-date", baseMs);
    expect(invalid.formatted).toBe("00:00");
    expect(invalid.isExpired).toBe(true);
    expect(invalid.isPermanent).toBe(false);
  });

  it("handles permanent flocks cleanly in English and Chinese", () => {
    const en = formatFreezeCountdown(PERMANENT_EXPIRES_AT, baseMs, "en");
    expect(en.isPermanent).toBe(true);
    expect(en.isExpired).toBe(false);
    expect(en.isUrgent).toBe(false);
    expect(en.isCritical).toBe(false);
    expect(en.formatted).toBe("Permanent");

    const zh = formatFreezeCountdown(PERMANENT_EXPIRES_AT, baseMs, "zh");
    expect(zh.isPermanent).toBe(true);
    expect(zh.formatted).toBe("永久开放");

    expect(formatTimeRemaining(PERMANENT_EXPIRES_AT, baseMs, "en")).toBe("Permanent");
    expect(formatTimeRemaining(PERMANENT_EXPIRES_AT, baseMs, "zh")).toBe("永久开放");
  });
});
