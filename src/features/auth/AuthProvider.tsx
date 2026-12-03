"use client";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";

export interface AuthUser { id: string; email: string; name: string; avatar?: string }
interface AuthCtx {
  configured: boolean; loading: boolean; user: AuthUser | null; client: SupabaseClient | null; error: boolean;
  signInWithGoogle: () => Promise<void>; signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

const toUser = (u: User | null | undefined): AuthUser | null => {
  if (!u) return null;
  const m = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return { id: u.id, email: u.email ?? "", name: m.full_name ?? m.name ?? u.email ?? "", avatar: m.avatar_url ?? m.picture };
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useMemo<SupabaseClient | null>(() => (typeof window === "undefined" ? null : getSupabase()), []);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState(false);

  useEffect(() => {
    const c = client;
    if (!c) return;
    let alive = true;
    c.auth.getSession().then(({ data }) => { if (alive) { setUser(toUser(data.session?.user)); setLoading(false); } }).catch(() => alive && setLoading(false));
    const { data } = c.auth.onAuthStateChange((_event, session) => { if (alive) { setUser(toUser(session?.user)); setLoading(false); } });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, [client]);

  const signInWithGoogle = useCallback(async () => {
    setError(false);
    const { error: e } = (await client?.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })) ?? { error: null };
    if (e) setError(true);
  }, [client]);
  const signOut = useCallback(async () => { await client?.auth.signOut(); setUser(null); }, [client]);

  const value = useMemo<AuthCtx>(() => ({ configured: supabaseConfigured, loading, user, client, error, signInWithGoogle, signOut }), [loading, user, client, error, signInWithGoogle, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}
