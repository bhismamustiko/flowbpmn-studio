"use client";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";

export interface AuthUser { id: string; email: string; name: string; avatar?: string }
interface AuthCtx {
  configured: boolean; loading: boolean; user: AuthUser | null; client: SupabaseClient | null; error: boolean; detail: string | null;
  signInWithGoogle: () => Promise<void>; signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

const toUser = (u: User | null | undefined): AuthUser | null => {
  if (!u) return null;
  const m = (u.user_metadata ?? {}) as Record<string, string | undefined>;
  return { id: u.id, email: u.email ?? "", name: m.full_name ?? m.name ?? u.email ?? "", avatar: m.avatar_url ?? m.picture };
};

export function AuthProvider({ children }: { children: ReactNode }) {
  // Alasan gagal login dibaca dari alamat halaman SEBELUM Supabase membersihkannya.
  const boot = useMemo(() => {
    if (typeof window === "undefined") return { client: null as SupabaseClient | null, urlError: null as string | null };
    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return { client: getSupabase(), urlError: q.get("error_description") ?? h.get("error_description") };
  }, []);
  const client = boot.client;
  const [detail, setDetail] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState(false);

  useEffect(() => {
    const c = client;
    if (!c) return;
    let alive = true;
    c.auth.getSession().then(({ data, error: e }) => { if (alive) { setUser(toUser(data.session?.user)); setDetail(data.session ? null : (e?.message ?? boot.urlError)); setLoading(false); } }).catch((e: Error) => { if (alive) { setDetail(e.message); setLoading(false); } });
    const { data } = c.auth.onAuthStateChange((_event, session) => { if (alive) { setUser(toUser(session?.user)); if (session) setDetail(null); setLoading(false); } });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, [client, boot.urlError]);

  const signInWithGoogle = useCallback(async () => {
    setError(false);
    const { error: e } = (await client?.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })) ?? { error: null };
    if (e) setError(true);
  }, [client]);
  const signOut = useCallback(async () => { await client?.auth.signOut(); setUser(null); }, [client]);

  const value = useMemo<AuthCtx>(() => ({ configured: supabaseConfigured, loading, user, client, error, detail, signInWithGoogle, signOut }), [loading, user, client, error, detail, signInWithGoogle, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}
