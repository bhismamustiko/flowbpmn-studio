"use client";
import { useAuth } from "@/features/auth/AuthProvider";
import { useSync } from "@/features/sync/SyncProvider";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n/dict";

export function SyncBadge() {
  const { t } = useI18n();
  const sync = useSync();
  if (!sync.enabled) return null;
  const map: Record<string, { text: Key; cls: string; icon: string }> = {
    idle: { text: "syncOk", cls: "text-white/70", icon: "☁" },
    syncing: { text: "syncSyncing", cls: "text-amber-300", icon: "⟳" },
    ok: { text: "syncOk", cls: "text-emerald-300", icon: "☁" },
    error: { text: "syncFailed", cls: "text-red-300", icon: "⚠" },
  };
  const m = map[sync.status];
  return <span className={`text-xs ${m.cls}`} role="status" title={sync.error ? t(`syncErr_${sync.error}` as Key) : undefined}>{m.icon} {t(m.text)}</span>;
}

/** Tombol masuk/keluar dan status sinkronisasi. Tidak tampil jika Supabase belum dikonfigurasi. */
export default function AccountMenu() {
  const { t } = useI18n();
  const auth = useAuth();
  const sync = useSync();
  if (!auth.configured) return null;
  if (auth.loading) return <span className="text-xs text-white/60">…</span>;
  if (!auth.user) {
    return (
      <button onClick={() => void auth.signInWithGoogle()} className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-[#14213d] hover:bg-amber-100">
        {t("authSignIn")}
      </button>
    );
  }
  return (
    <div className="flex items-center gap-3">
      <span className="hidden max-w-[16ch] truncate text-xs text-white/80 sm:inline" title={auth.user.email}>{auth.user.name || auth.user.email}</span>
      <SyncBadge />
      <button onClick={() => void sync.syncNow()} disabled={sync.status === "syncing"} className="rounded-md border border-white/25 px-2.5 py-1 text-xs font-medium text-white/90 hover:bg-white/10 disabled:opacity-40">{t("syncNow")}</button>
      <button onClick={() => void auth.signOut()} className="rounded-md px-2.5 py-1 text-xs font-medium text-white/80 hover:bg-white/10">{t("authSignOut")}</button>
    </div>
  );
}
