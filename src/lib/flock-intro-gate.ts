export const INTRO_PLAYED_SESSION_KEY = "popflock:intro-played";

const AUTOMATED_CRAWLER_UA_RE =
  /bot|crawler|spider|slurp|lighthouse|pagespeed|chrome-lighthouse|headless|oai-searchbot|perplexitybot|claudebot|claude-searchbot|gptbot|chatgpt-user/i;

export function isAutomatedClientOrReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return true;
  }
  const nav = window.navigator;
  if (nav?.webdriver) return true;
  if (AUTOMATED_CRAWLER_UA_RE.test(nav?.userAgent || "")) {
    return true;
  }
  return false;
}

export function shouldSkipFlockIntro(): boolean {
  if (isAutomatedClientOrReducedMotion()) return true;
  try {
    if (window.sessionStorage.getItem(INTRO_PLAYED_SESSION_KEY) === "1") {
      return true;
    }
  } catch {
    // ignore storage errors in restricted browsing contexts
  }
  return false;
}

export function markFlockIntroPlayed(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(INTRO_PLAYED_SESSION_KEY, "1");
  } catch {
    // ignore storage errors in restricted browsing contexts
  }
}
