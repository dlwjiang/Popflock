"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type Locale = "en" | "zh";

const LOCALE_STORAGE_KEY = "geocache:locale";

interface LocaleContextValue {
  locale: Locale;
  isZh: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  isZh: false,
  setLocale: () => {},
  toggleLocale: () => {},
});

function readInitialLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
    const navLang = (window.navigator.language || "").toLowerCase();
    if (navLang.startsWith("zh")) return "zh";
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    const initial = readInitialLocale();
    setLocaleState(initial);
    document.documentElement.lang = initial === "zh" ? "zh-CN" : "en";
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
    }
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "en" ? "zh" : "en");
  }, [locale, setLocale]);

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      isZh: locale === "zh",
      setLocale,
      toggleLocale,
    }),
    [locale, setLocale, toggleLocale]
  );

  return (
    <LocaleContext.Provider value={value}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}

/**
 * Compact segmented EN / 中 switcher designed for minimal chrome headers.
 */
export function LocaleToggle({ className = "" }: { className?: string }) {
  const { locale, isZh, setLocale } = useLocale();

  return (
    <div
      role="group"
      aria-label={isZh ? "切换语言" : "Language"}
      className={`inline-flex h-8 items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5 text-[11px] font-medium ${className}`}
    >
      <button
        type="button"
        onClick={() => setLocale("en")}
        aria-pressed={locale === "en"}
        className={`rounded-full px-2 py-0.5 transition-all duration-150 active:scale-95 ${
          locale === "en"
            ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLocale("zh")}
        aria-pressed={locale === "zh"}
        className={`rounded-full px-2 py-0.5 transition-all duration-150 active:scale-95 ${
          locale === "zh"
            ? "bg-[var(--accent-ink)] text-[var(--accent-contrast)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
            : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
        }`}
      >
        中
      </button>
    </div>
  );
}
