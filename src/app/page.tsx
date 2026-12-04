"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n/dict";
import LangSwitch from "@/components/shared/LangSwitch";
import AccountMenu from "@/components/shared/AccountMenu";
import { useAuth } from "@/features/auth/AuthProvider";
import { useSync } from "@/features/sync/SyncProvider";
import { isBpmnXml } from "@/features/bpmn/template";
import { createProject, deleteProject, duplicateProject, isDirty, listProjects, renameProject, type Project } from "@/features/projects/repository";

export default function Dashboard() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const sync = useSync();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);

  const refresh = useCallback(async () => setProjects(await listProjects()), []);
  useEffect(() => {
    let active = true;
    listProjects().then((list) => { if (active) setProjects(list); });
    return () => { active = false; };
  }, [sync.tick]);

  const onNew = async () => { const p = await createProject(t("untitled")); sync.requestSync(p.id); router.push(`/editor/${p.id}`); };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    const xml = await file.text();
    if (!isBpmnXml(xml)) { alert(t("invalidFile")); return; }
    const { validateBpmnXml } = await import("@/features/bpmn/validator");
    const bad = (await validateBpmnXml(xml)).find((i) => i.code === "xmlInvalid");
    if (bad) { alert(`${t("invalidFile")}\n(${bad.detail ?? ""})`); return; }
    const p = await createProject(file.name.replace(/\.(bpmn|xml)$/i, ""), xml);
    sync.requestSync(p.id);
    router.push(`/editor/${p.id}`);
  };

  const onRename = async (p: Project) => {
    const name = prompt(t("namePrompt"), p.name)?.trim();
    if (name) { await renameProject(p.id, name); await refresh(); sync.requestSync(p.id); }
  };
  const onDuplicate = async (p: Project) => { await duplicateProject(p.id, t("copySuffix")); await refresh(); sync.requestSync(); };
  const onDelete = async (p: Project) => { if (confirm(t("confirmDelete"))) { await deleteProject(p.id); await refresh(); sync.requestSync(); } };

  const btn = "rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100";

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between bg-[#14213d] px-6 py-3 text-white">
        <div className="flex items-center gap-3">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
            <circle cx="5" cy="14" r="3.5" fill="none" stroke="#fbbf24" strokeWidth="2" />
            <rect x="11" y="9" width="8" height="10" rx="2" fill="none" stroke="#fff" strokeWidth="2" />
            <circle cx="24" cy="14" r="3" fill="#fbbf24" />
          </svg>
          <span className="text-lg font-semibold tracking-tight">{t("appName")}</span>
        </div>
        <div className="flex items-center gap-4">
          <AccountMenu />
          <LangSwitch />
        </div>
      </header>
      {auth.error && <p className="bg-red-50 px-6 py-2 text-sm text-red-700" role="alert">{t("authError")}</p>}
      {auth.detail && !auth.user && <p className="break-words bg-red-50 px-6 py-2 text-sm text-red-700" role="alert">{t("authDetail", { msg: auth.detail })}</p>}
      {sync.error && <p className="bg-amber-50 px-6 py-2 text-sm text-amber-900" role="alert">{t(`syncErr_${sync.error}` as Key)}</p>}
      {sync.conflicts > 0 && (
        <p className="flex items-center justify-between bg-amber-100 px-6 py-2 text-sm text-amber-900" role="status">
          <span>{t("syncConflict", { n: sync.conflicts })}</span>
          <button onClick={sync.dismissConflicts} className="ml-4 rounded px-2 py-0.5 text-xs font-semibold hover:bg-amber-200">{t("dismiss")}</button>
        </p>
      )}

      <main className="mx-auto max-w-5xl px-6 py-12">
        <h1 className="max-w-2xl text-3xl font-semibold leading-tight text-[#14213d]">{t("tagline")}</h1>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button onClick={onNew} className="rounded-lg bg-[#14213d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d2f55]">+ {t("newProject")}</button>
          <button onClick={() => fileRef.current?.click()} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#14213d] hover:bg-slate-50">{t("importBpmn")}</button>
          <Link href="/ai" className="rounded-lg border border-amber-300 bg-amber-50 px-5 py-2.5 text-sm font-semibold text-[#14213d] hover:bg-amber-100">✦ {t("aiGenerator")}</Link>
          <input ref={fileRef} type="file" accept=".bpmn,.xml" hidden onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ""; }} />
        </div>

        <h2 className="mt-14 text-sm font-semibold uppercase tracking-wider text-slate-500">{t("recentProjects")}</h2>
        {projects === null ? (
          <p className="mt-4 text-slate-500">{t("loading")}</p>
        ) : projects.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 p-8 text-slate-500">{t("noProjects")}</p>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <Link href={`/editor/${p.id}`} className="block">
                  <div className="truncate text-base font-semibold text-[#14213d]">{p.name}</div>
                  <div className="mt-1 text-xs text-slate-500">{t("updated")}: {new Date(p.updatedAt).toLocaleString(lang === "id" ? "id-ID" : "en-US")}</div>
                  {auth.user && (
                    <div className="mt-1 text-xs">
                      {p.sync && p.sync.ownerId !== auth.user.id ? <span className="text-slate-400">{t("syncLocalOnly")}</span>
                        : isDirty(p) ? <span className="text-amber-700">⟳ {t("syncPending")}</span>
                        : <span className="text-emerald-700">☁ {t("syncOk")}</span>}
                    </div>
                  )}
                </Link>
                <div className="mt-3 flex flex-wrap gap-1 border-t border-slate-100 pt-3">
                  <Link href={`/editor/${p.id}`} className={`${btn} !text-[#14213d] font-semibold`}>{t("open")}</Link>
                  <button className={btn} onClick={() => onRename(p)}>{t("rename")}</button>
                  <button className={btn} onClick={() => onDuplicate(p)}>{t("duplicate")}</button>
                  <button className={`${btn} !text-red-600`} onClick={() => onDelete(p)}>{t("delete")}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
