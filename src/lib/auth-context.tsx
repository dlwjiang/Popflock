"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  clearAllStoredHostTokens,
  loadPreferredAvatar,
  loadPreferredName,
  savePreferredAvatar,
  savePreferredName,
} from "./client-storage";
import type {
  AuthUserSummary,
  OAuthProviderId,
  UserCacheSummary,
  UserProfileRecord,
} from "./types";

function isSupabaseBrowserEnvConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

function hasSupabaseAuthCookie(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)sb-[^=]+=/.test(document.cookie);
}

interface AccountPayload {
  authEnabled: boolean;
  billingConfigured?: boolean;
  isPro?: boolean;
  hasBillingPortal?: boolean;
  user: AuthUserSummary | null;
  profile: UserProfileRecord | null;
  myCaches: UserCacheSummary[];
}

export type UpgradeReason = "ai" | "lifespan" | "general";

interface AuthContextValue {
  authEnabled: boolean;
  billingConfigured: boolean;
  isPro: boolean;
  hasBillingPortal: boolean;
  loading: boolean;
  user: AuthUserSummary | null;
  profile: UserProfileRecord | null;
  myCaches: UserCacheSummary[];
  effectiveDisplayName: string | null;
  effectiveAvatarId: string | null;
  authError: string | null;
  clearAuthError: () => void;
  signInModalOpen: boolean;
  openSignInModal: (error?: string | null) => void;
  closeSignInModal: () => void;
  upgradeModalOpen: boolean;
  upgradeReason: UpgradeReason;
  openUpgradeModal: (reason?: UpgradeReason) => void;
  closeUpgradeModal: () => void;
  startCheckout: (returnPath?: string) => Promise<{ error?: string }>;
  openBillingPortal: (returnPath?: string) => Promise<{ error?: string }>;
  signInWithProvider: (
    provider: OAuthProviderId,
    nextPath?: string
  ) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  updateProfile: (patch: {
    displayName?: string | null;
    avatarId?: string | null;
  }) => Promise<void>;
  refreshAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const browserConfigured = isSupabaseBrowserEnvConfigured();
  const [authEnabled, setAuthEnabled] = useState<boolean>(browserConfigured);
  const [billingConfigured, setBillingConfigured] = useState<boolean>(false);
  const [isPro, setIsPro] = useState<boolean>(false);
  const [hasBillingPortal, setHasBillingPortal] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(browserConfigured);
  const [user, setUser] = useState<AuthUserSummary | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [myCaches, setMyCaches] = useState<UserCacheSummary[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signInModalOpen, setSignInModalOpen] = useState<boolean>(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason>("general");
  const requestSeqRef = useRef(0);
  const hasFetchedAccountRef = useRef(false);

  const syncLocalPreferences = useCallback(
    (nextUser: AuthUserSummary | null, nextProfile: UserProfileRecord | null) => {
      if (!nextUser) return;
      const preferredName = nextProfile?.displayName?.trim() || nextUser.displayName?.trim();
      if (preferredName && (!loadPreferredName() || nextProfile?.displayName)) {
        savePreferredName(preferredName);
      }
      if (nextProfile?.avatarId && (!loadPreferredAvatar() || nextProfile.avatarId)) {
        savePreferredAvatar(nextProfile.avatarId);
      }
    },
    []
  );

  const refreshAccount = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as AccountPayload;
      if (seq !== requestSeqRef.current) return;
      hasFetchedAccountRef.current = true;
      setAuthEnabled(Boolean(data.authEnabled));
      setBillingConfigured(Boolean(data.billingConfigured));
      setIsPro(Boolean(data.isPro));
      setHasBillingPortal(Boolean(data.hasBillingPortal));
      setUser(data.user ?? null);
      setProfile(data.profile ?? null);
      setMyCaches(Array.isArray(data.myCaches) ? data.myCaches : []);
      syncLocalPreferences(data.user ?? null, data.profile ?? null);
    } catch {
      // Non-fatal; app remains fully usable in guest mode.
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [syncLocalPreferences]);

  useEffect(() => {
    let returnedFromBilling = false;
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const errParam = url.searchParams.get("auth_error");
      const billingParam = url.searchParams.get("billing");
      let urlChanged = false;
      if (errParam) {
        setAuthError(errParam);
        setSignInModalOpen(true);
        url.searchParams.delete("auth_error");
        urlChanged = true;
      }
      if (billingParam === "success" || billingParam === "canceled") {
        returnedFromBilling = billingParam === "success";
        url.searchParams.delete("billing");
        urlChanged = true;
      }
      if (urlChanged) {
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
    }

    if (!browserConfigured || (!hasSupabaseAuthCookie() && !returnedFromBilling)) {
      setAuthEnabled(browserConfigured);
      setLoading(false);
      return;
    }

    void refreshAccount();

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    void import("./supabase-browser").then(({ getSupabaseBrowserClient }) => {
      if (cancelled) return;
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event) => {
        if (
          event === "SIGNED_IN" ||
          event === "SIGNED_OUT" ||
          event === "TOKEN_REFRESHED" ||
          event === "USER_UPDATED"
        ) {
          void refreshAccount();
        }
      });
      unsubscribe = () => subscription.unsubscribe();
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [browserConfigured, refreshAccount]);

  const signInWithProvider = useCallback(
    async (
      provider: OAuthProviderId,
      nextPath?: string
    ): Promise<{ error?: string }> => {
      if (!isSupabaseBrowserEnvConfigured()) {
        return { error: "auth_not_configured" };
      }
      const { getSupabaseBrowserClient } = await import("./supabase-browser");
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        return { error: "auth_not_configured" };
      }

      const fallbackPath =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/";
      const targetNext = nextPath && nextPath.startsWith("/") ? nextPath : fallbackPath;
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(
        targetNext
      )}`;

      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
        },
      });

      if (error) {
        return { error: error.message };
      }
      return {};
    },
    []
  );

  const signOut = useCallback(async () => {
    if (isSupabaseBrowserEnvConfigured()) {
      const { getSupabaseBrowserClient } = await import("./supabase-browser");
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
    }
    clearAllStoredHostTokens();
    setUser(null);
    setProfile(null);
    setMyCaches([]);
    setIsPro(false);
    setHasBillingPortal(false);
  }, []);

  const updateProfile = useCallback(
    async (patch: { displayName?: string | null; avatarId?: string | null }) => {
      if (!user) return;
      try {
        const res = await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { profile: UserProfileRecord | null };
        if (data.profile) {
          setProfile(data.profile);
        }
      } catch {
        // Non-fatal; local preferences already saved.
      }
    },
    [user]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const openSignInModal = useCallback((error?: string | null) => {
    if (error !== undefined) {
      setAuthError(error);
    } else {
      setAuthError(null);
    }
    setSignInModalOpen(true);
  }, []);
  const closeSignInModal = useCallback(() => {
    setSignInModalOpen(false);
    setAuthError(null);
  }, []);

  const openUpgradeModal = useCallback(
    (reason: UpgradeReason = "general") => {
      setUpgradeReason(reason);
      setUpgradeModalOpen(true);
      if (!hasFetchedAccountRef.current) {
        void refreshAccount();
      }
    },
    [refreshAccount]
  );
  const closeUpgradeModal = useCallback(() => {
    setUpgradeModalOpen(false);
  }, []);

  const startCheckout = useCallback(
    async (returnPath?: string): Promise<{ error?: string }> => {
      try {
        const fallbackPath =
          typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}`
            : "/";
        const res = await fetch("/api/billing/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            returnPath: returnPath && returnPath.startsWith("/") ? returnPath : fallbackPath,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          return { error: data.error || "Could not start checkout." };
        }
        window.location.assign(data.url);
        return {};
      } catch {
        return { error: "Network error while starting checkout." };
      }
    },
    []
  );

  const openBillingPortal = useCallback(
    async (returnPath?: string): Promise<{ error?: string }> => {
      try {
        const fallbackPath =
          typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}`
            : "/";
        const res = await fetch("/api/billing/portal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            returnPath: returnPath && returnPath.startsWith("/") ? returnPath : fallbackPath,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          return { error: data.error || "Could not open billing portal." };
        }
        window.location.assign(data.url);
        return {};
      } catch {
        return { error: "Network error while opening billing portal." };
      }
    },
    []
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      authEnabled,
      billingConfigured,
      isPro,
      hasBillingPortal,
      loading,
      user,
      profile,
      myCaches,
      effectiveDisplayName: profile?.displayName?.trim() || user?.displayName || null,
      effectiveAvatarId: profile?.avatarId ?? null,
      authError,
      clearAuthError,
      signInModalOpen,
      openSignInModal,
      closeSignInModal,
      upgradeModalOpen,
      upgradeReason,
      openUpgradeModal,
      closeUpgradeModal,
      startCheckout,
      openBillingPortal,
      signInWithProvider,
      signOut,
      updateProfile,
      refreshAccount,
    }),
    [
      authEnabled,
      billingConfigured,
      isPro,
      hasBillingPortal,
      loading,
      user,
      profile,
      myCaches,
      authError,
      clearAuthError,
      signInModalOpen,
      openSignInModal,
      closeSignInModal,
      upgradeModalOpen,
      upgradeReason,
      openUpgradeModal,
      closeUpgradeModal,
      startCheckout,
      openBillingPortal,
      signInWithProvider,
      signOut,
      updateProfile,
      refreshAccount,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
