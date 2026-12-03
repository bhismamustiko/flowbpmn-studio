"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { appRepository } from "@/features/projects/repository";
import { useI18n } from "@/lib/i18n";
import { createSupabaseCloud, SyncError, type SyncErrorKind } from "./cloud";
import { syncProjects } from "./sync";

export type SyncStatus = "idle" | "syncing" | "ok" | "error";
interface SyncCtx {
  enabled: boolean; status: SyncStatus; error: SyncErrorKind | null; lastSyncedAt: number | null; conflicts: number; tick: number;
  syncNow: () => Promise<void>; requestSync: (id?: string) => void; dismissConflicts: () => void;
}
const Ctx = createContext<SyncCtx | null>(null);
type Target = { all: boolean; id?: string };
const DEBOUNCE_MS = 2000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const { user, client } = useAuth();
  const { t } = useI18n();
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; });
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [error, setError] = useState<SyncErrorKind | null>(null);
  const [lastSyncedAt, setLast] = useState<number | null>(null);
  const [conflicts, setConflicts] = useState(0);
  const [tick, setTick] = useState(0);
  const running = useRef(false);
  const pending = useRef<Target | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const userId = user?.id;

  const merge = (a: Target | null, b: Target): Target => (!a ? b : { all: a.all || b.all || a.id !== b.id, id: a.id === b.id ? a.id : undefined });

  const run = useCallback(async (target: Target): Promise<void> => {
    if (!userId || !client) return;
    if (running.current) { pending.current = merge(pending.current, target); return; }
    running.current = true;
    setStatus("syncing");
    try {
      const r = await syncProjects(appRepository, createSupabaseCloud(client), userId, { onlyId: target.all ? undefined : target.id, conflictSuffix: tRef.current("conflictSuffix") });
      setConflicts((c) => c + r.conflicts);
      setLast(Date.now());
      setError(null);
      setStatus("ok");
      setTick((n) => n + 1);
    } catch (e) {
      setError(e instanceof SyncError ? e.kind : "cloud");
      setStatus("error");
    } finally {
      running.current = false;
      const next = pending.current;
      pending.current = null;
      if (next) void run(next);
    }
  }, [userId, client]);

  const requestSync = useCallback((id?: string) => {
    if (!userId) return;
    pending.current = merge(pending.current, id ? { all: false, id } : { all: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const t2 = pending.current;
      pending.current = null;
      if (t2) void run(t2);
    }, DEBOUNCE_MS);
  }, [userId, run]);

  const syncNow = useCallback(() => run({ all: true }), [run]);

  // sinkron penuh saat login terdeteksi, dan saat kembali ke tab (untuk mengambil perubahan dari perangkat lain)
  useEffect(() => {
    if (!userId) return;
    void run({ all: true });
    const onVisible = () => { if (document.visibilityState === "visible") void run({ all: true }); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); clearTimeout(timer.current); };
  }, [userId, run]);

  const value = useMemo<SyncCtx>(() => ({
    enabled: Boolean(userId && client), status: userId ? status : "idle", error: userId ? error : null, lastSyncedAt, conflicts: userId ? conflicts : 0, tick, syncNow, requestSync, dismissConflicts: () => setConflicts(0),
  }), [userId, client, status, error, lastSyncedAt, conflicts, tick, syncNow, requestSync]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSync must be used inside SyncProvider");
  return c;
}
