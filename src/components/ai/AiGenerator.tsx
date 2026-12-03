"use client";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import LangSwitch from "@/components/shared/LangSwitch";
import ValidationPanel from "@/components/editor/ValidationPanel";
import { MAX_DESCRIPTION, MIN_DESCRIPTION } from "@/features/ai/prompt";
import type { ValidationIssue } from "@/features/bpmn/validator";
import { createProject } from "@/features/projects/repository";
import { useSync } from "@/features/sync/SyncProvider";
import { useI18n } from "@/lib/i18n";
import { dict, type Key } from "@/lib/i18n/dict";

interface Result { title: string; xml: string; stats: { elements: number; flows: number; actors: number }; issues: ValidationIssue[] }

/* eslint-disable @typescript-eslint/no-explicit-any */
function Preview({ xml }: { xml: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const v: any = new NavigatedViewer({ container: ref.current });
    v.importXML(xml).then(() => v.get("canvas").zoom("fit-viewport", "auto")).catch(() => {});
    return () => v.destroy();
  }, [xml]);
  return <div ref={ref} className="canvas-dots h-full w-full" />;
}

export default function AiGenerator() {
  const { t } = useI18n();
  const router = useRouter();
  const { requestSync } = useSync();
  const [desc, setDesc] = useState("");
  const [code, setCode] = useState(() => { try { return sessionStorage.getItem("flowbpmn-ai-code") ?? ""; } catch { return ""; } });
  const [busy, setBusy] = useState(false);
  const [errKey, setErrKey] = useState<Key | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const generate = async () => {
    setBusy(true); setErrKey(null); setResult(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 58_000);
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json", "x-access-code": code }, body: JSON.stringify({ description: desc }), signal: ctrl.signal });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setResult(data);
        try { sessionStorage.setItem("flowbpmn-ai-code", code); } catch {}
      } else {
        const k = `aiErr_${data?.error}` as Key;
        setErrKey(k in dict.id ? k : "aiErr_unknown");
      }
    } catch (e) {
      setErrKey((e as Error)?.name === "AbortError" ? "aiErr_timeout" : "aiErr_network");
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  };

  const openInEditor = async () => {
    if (!result) return;
    const p = await createProject(result.title, result.xml);
    requestSync(p.id);
    router.push(`/editor/${p.id}`);
  };

  const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200";
  const ready = !busy && desc.trim().length >= MIN_DESCRIPTION && code.trim() !== "";
  const examples: Key[] = ["aiEx1", "aiEx2", "aiEx3"];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between bg-[#14213d] px-6 py-3 text-white">
        <Link href="/" className="text-sm font-medium text-white/90 hover:text-white">← {t("back")}</Link>
        <span className="text-lg font-semibold tracking-tight">✦ {t("aiTitle")}</span>
        <LangSwitch />
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-6 py-8 lg:grid-cols-[26rem_1fr]">
        <section className="space-y-4">
          <p className="text-sm text-slate-600">{t("aiIntro")}</p>
          <label className="block text-sm font-medium text-[#14213d]">{t("aiDescLabel")}
            <textarea value={desc} onChange={(e) => setDesc(e.target.value.slice(0, MAX_DESCRIPTION))} rows={8} placeholder={t("aiDescPlaceholder")} className={`${field} mt-1 font-normal`} />
            <span className="mt-1 block text-right text-xs font-normal text-slate-400">{desc.length}/{MAX_DESCRIPTION}</span>
          </label>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("aiExamples")}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {examples.map((k, i) => (
                <button key={k} onClick={() => setDesc(t(k))} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700 hover:bg-slate-50">#{i + 1}</button>
              ))}
            </div>
          </div>
          <label className="block text-sm font-medium text-[#14213d]">{t("aiCodeLabel")}
            <input type="password" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className={`${field} mt-1 font-normal`} />
            <span className="mt-1 block text-xs font-normal text-slate-500">{t("aiCodeHint")}</span>
          </label>
          <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">{t("aiPrivacy")}</p>
          <button onClick={() => void generate()} disabled={!ready} className="w-full rounded-lg bg-[#14213d] py-2.5 text-sm font-semibold text-white hover:bg-[#1d2f55] disabled:opacity-40">
            {busy ? t("aiGenerating") : result ? t("aiRegenerate") : t("aiGenerate")}
          </button>
          {errKey && <p className="rounded-md bg-red-50 p-3 text-sm text-red-700" role="alert">{t(errKey)}</p>}
        </section>

        <section className="flex min-h-[32rem] flex-col">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{t("aiPreview")}</h2>
          <div className="mt-2 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {result ? <Preview xml={result.xml} /> : (
              <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-400">{busy ? t("aiGenerating") : t("aiPreviewEmpty")}</div>
            )}
          </div>
          {result && (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#14213d]">{result.title}</div>
                  <div className="text-xs text-slate-500">{t("aiStats", { actors: result.stats.actors, elements: result.stats.elements, flows: result.stats.flows })}</div>
                </div>
                <button onClick={() => void openInEditor()} className="rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-[#14213d] hover:bg-amber-300">{t("aiOpenEditor")} →</button>
              </div>
              {result.issues.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{t("aiNotes")}</h3>
                  <ValidationPanel issues={result.issues} onSelect={() => {}} />
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
